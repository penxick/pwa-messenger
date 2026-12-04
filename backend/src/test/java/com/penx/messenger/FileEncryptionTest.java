package com.penx.messenger;

import com.penx.messenger.service.FileEncryptionService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.io.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class FileEncryptionTest {
    @Test void parallelDifferentKeysKeepCipherStateAndGlobalProviderOrderIsolated() throws Exception {
        var providers = java.security.Security.getProviders();
        var services = new ArrayList<FileEncryptionService>();
        var files = new ArrayList<Path>();
        var payloads = new ArrayList<byte[]>();
        for (int i = 0; i < 4; i++) {
            var encryption = service((byte) (i + 1));
            byte[] data = new byte[65536]; new Random(i).nextBytes(data);
            Path file = directory.resolve("key-" + i + ".enc");
            encryption.encrypt(new ByteArrayInputStream(data), file);
            services.add(encryption); files.add(file); payloads.add(data);
        }
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(4)) {
            var gate = new java.util.concurrent.CountDownLatch(1);
            var jobs = new ArrayList<java.util.concurrent.Future<?>>();
            for (int i = 0; i < 4; i++) {
                final int key = i;
                jobs.add(executor.submit(() -> {
                    gate.await();
                    for (int round = 0; round < 4; round++) try (var input = services.get(key).openDecrypted(files.get(key))) {
                        assertArrayEquals(payloads.get(key), input.readAllBytes());
                    }
                    return null;
                }));
            }
            gate.countDown();
            for (var job : jobs) job.get(30, java.util.concurrent.TimeUnit.SECONDS);
        }
        var after = java.security.Security.getProviders();
        assertEquals(providers.length, after.length);
        for (int i = 0; i < providers.length; i++) assertSame(providers[i], after[i], "Local decryption must not replace/reorder providers used by Push");
    }
    @Test void concurrentDownloadsRespectLimitAndRecover() throws Exception {
        var encryption = new FileEncryptionService(Base64.getEncoder().encodeToString(new byte[32]), 2, 1024 * 1024);
        Path file = directory.resolve("concurrent.enc");
        encryption.encrypt(new ByteArrayInputStream(new byte[65536]), file);
        var start = new java.util.concurrent.CountDownLatch(1);
        var attempted = new java.util.concurrent.CountDownLatch(4);
        var release = new java.util.concurrent.CountDownLatch(1);
        var opened = new java.util.concurrent.atomic.AtomicInteger();
        var rejected = new java.util.concurrent.atomic.AtomicInteger();
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(4)) {
            var futures = new ArrayList<java.util.concurrent.Future<?>>();
            try {
                for (int i = 0; i < 4; i++) futures.add(executor.submit(() -> {
                    start.await();
                    InputStream input = null;
                    try {
                        try { input = encryption.openDecrypted(file); opened.incrementAndGet(); }
                        catch (com.penx.messenger.exception.AttachmentCapacityException expected) { rejected.incrementAndGet(); }
                        finally { attempted.countDown(); }
                        if (!release.await(10, java.util.concurrent.TimeUnit.SECONDS)) throw new IOException("Timed out");
                        if (input != null) assertEquals(0, input.read());
                    } finally { if (input != null) input.close(); }
                    return null;
                }));
                start.countDown();
                assertTrue(attempted.await(10, java.util.concurrent.TimeUnit.SECONDS));
                assertEquals(2, opened.get());
                assertEquals(2, rejected.get());
            } finally { release.countDown(); }
            for (var future : futures) future.get(10, java.util.concurrent.TimeUnit.SECONDS);
        }
        try (var input = encryption.openDecrypted(file)) { assertEquals(65536, input.readAllBytes().length); }
    }
    @TempDir Path directory;
    private FileEncryptionService service(byte value) {
        byte[] key = new byte[32]; Arrays.fill(key, value);
        return new FileEncryptionService(Base64.getEncoder().encodeToString(key));
    }
    @Test void roundTripPreservesBytesAndUsesFreshIv() throws Exception {
        byte[] data = new byte[1024 * 1024]; new Random(42).nextBytes(data);
        var encryption = service((byte) 1);
        Path first = directory.resolve("first.enc"), second = directory.resolve("second.enc");
        encryption.encrypt(new ByteArrayInputStream(data), first);
        encryption.encrypt(new ByteArrayInputStream(data), second);
        assertFalse(Arrays.equals(Files.readAllBytes(first), Files.readAllBytes(second)));
        try (var input = encryption.openDecrypted(first)) { assertArrayEquals(data, input.readAllBytes()); }
    }
    @Test void existingDestinationSurvivesFailedCreate() throws Exception {
        Path file = directory.resolve("existing.enc");
        Files.writeString(file, "existing data");
        assertThrows(IOException.class, () -> service((byte) 1).encrypt(new ByteArrayInputStream(new byte[]{1}), file));
        assertEquals("existing data", Files.readString(file));
    }
    @Test void ninetyMiBAttachmentRoundTripMatchesDigest() throws Exception {
        long size = 90L * 1024 * 1024;
        var expected = java.security.MessageDigest.getInstance("SHA-256");
        var actual = java.security.MessageDigest.getInstance("SHA-256");
        InputStream generated = new InputStream() {
            long position;
            @Override public int read() {
                if (position == size) return -1;
                return (int) (position++ % 251);
            }
            @Override public int read(byte[] bytes, int offset, int length) {
                if (length == 0) return 0;
                if (position == size) return -1;
                int count = (int) Math.min(length, size - position);
                for (int i = 0; i < count; i++) bytes[offset + i] = (byte) (position++ % 251);
                return count;
            }
        };
        Path file = directory.resolve("large.enc");
        var encryption = service((byte) 3);
        long started = System.nanoTime();
        encryption.encrypt(new java.security.DigestInputStream(generated, expected), file);
        long encryptedAt = System.nanoTime();
        assertEquals(size + 8 + 12 + 16, Files.size(file));
        long count;
        try (var input = new java.security.DigestInputStream(encryption.openDecrypted(file), actual)) {
            count = input.transferTo(OutputStream.nullOutputStream());
        }
        assertEquals(size, count);
        assertArrayEquals(expected.digest(), actual.digest());
        System.out.printf("AUDIT encryption 90MiB encrypt_ms=%d decrypt_ms=%d%n",
            (encryptedAt - started) / 1_000_000, (System.nanoTime() - encryptedAt) / 1_000_000);
    }
    @Test void partialNewFileIsRemovedAfterInputFailure() {
        Path file = directory.resolve("partial.enc");
        InputStream broken = new InputStream() { public int read() throws IOException { throw new IOException("synthetic failure"); } };
        assertThrows(IOException.class, () -> service((byte) 1).encrypt(broken, file));
        assertFalse(Files.exists(file));
    }
    @Test void corruptionAndWrongKeyFailAuthentication() throws Exception {
        var before = decryptedSpools();
        Path file = directory.resolve("auth.enc");
        var encryption = service((byte) 1);
        encryption.encrypt(new ByteArrayInputStream(new byte[]{1, 2, 3}), file);
        assertThrows(IOException.class, () -> service((byte) 2).openDecrypted(file));
        byte[] bytes = Files.readAllBytes(file); bytes[bytes.length - 1] ^= 1; Files.write(file, bytes);
        assertThrows(IOException.class, () -> encryption.openDecrypted(file));
        assertEquals(before, decryptedSpools());
    }
    private Set<Path> decryptedSpools() throws IOException {
        try (var paths = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return paths.filter(path -> path.getFileName().toString().startsWith("penx-decrypted-"))
                .collect(java.util.stream.Collectors.toSet());
        }
    }
    @Test void closingPartiallyReadStreamRemovesSpool() throws Exception {
        var before = decryptedSpools();
        Path file = directory.resolve("partial-read.enc");
        var encryption = service((byte) 1);
        encryption.encrypt(new ByteArrayInputStream(new byte[65536]), file);
        try (var input = encryption.openDecrypted(file)) { assertEquals(0, input.read()); }
        assertEquals(before, decryptedSpools());
    }
    @Test void truncatedHeaderAndInvalidKeyAreRejected() throws Exception {
        Path file = directory.resolve("short.enc"); Files.write(file, new byte[]{1, 2});
        assertThrows(IOException.class, () -> service((byte) 1).openDecrypted(file));
        assertThrows(IllegalStateException.class, () -> new FileEncryptionService("invalid"));
    }
    @Test void streamLimitRemainsReservedUntilCloseAndCloseIsIdempotent() throws Exception {
        var encryption = new FileEncryptionService(Base64.getEncoder().encodeToString(new byte[32]), 1, 1024);
        Path file = directory.resolve("limited.enc");
        encryption.encrypt(new ByteArrayInputStream(new byte[100]), file);
        var first = encryption.openDecrypted(file);
        try {
            first.readAllBytes();
            assertThrows(com.penx.messenger.exception.AttachmentCapacityException.class, () -> encryption.openDecrypted(file));
        } finally { first.close(); first.close(); }
        try (var second = encryption.openDecrypted(file)) {
            assertEquals(100, second.readAllBytes().length);
            assertThrows(com.penx.messenger.exception.AttachmentCapacityException.class, () -> encryption.openDecrypted(file));
        }
    }
    @Test void diskBudgetAndAuthenticationFailureReleaseReservations() throws Exception {
        String key = Base64.getEncoder().encodeToString(new byte[32]);
        var encryption = new FileEncryptionService(key, 8, 200);
        Path file = directory.resolve("budget.enc");
        encryption.encrypt(new ByteArrayInputStream(new byte[100]), file);
        try (var first = encryption.openDecrypted(file)) {
            assertThrows(com.penx.messenger.exception.AttachmentCapacityException.class, () -> encryption.openDecrypted(file));
        }
        byte[] valid = Files.readAllBytes(file);
        byte[] corrupt = valid.clone(); corrupt[corrupt.length - 1] ^= 1; Files.write(file, corrupt);
        assertThrows(IOException.class, () -> encryption.openDecrypted(file));
        Files.write(file, valid);
        try (var recovered = encryption.openDecrypted(file)) { assertEquals(100, recovered.readAllBytes().length); }
        var tooSmall = new FileEncryptionService(key, 8, 100);
        assertThrows(com.penx.messenger.exception.AttachmentCapacityException.class, () -> tooSmall.openDecrypted(file));
    }
}
