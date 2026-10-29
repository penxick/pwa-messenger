package com.penx.messenger;

import com.penx.messenger.service.FileEncryptionService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.io.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class FileEncryptionTest {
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
    @Test void partialNewFileIsRemovedAfterInputFailure() {
        Path file = directory.resolve("partial.enc");
        InputStream broken = new InputStream() { public int read() throws IOException { throw new IOException("synthetic failure"); } };
        assertThrows(IOException.class, () -> service((byte) 1).encrypt(broken, file));
        assertFalse(Files.exists(file));
    }
    @Test void corruptionAndWrongKeyFailAuthentication() throws Exception {
        Path file = directory.resolve("auth.enc");
        var encryption = service((byte) 1);
        encryption.encrypt(new ByteArrayInputStream(new byte[]{1, 2, 3}), file);
        assertThrows(IOException.class, () -> { try (var input = service((byte) 2).openDecrypted(file)) { input.readAllBytes(); } });
        byte[] bytes = Files.readAllBytes(file); bytes[bytes.length - 1] ^= 1; Files.write(file, bytes);
        assertThrows(IOException.class, () -> { try (var input = encryption.openDecrypted(file)) { input.readAllBytes(); } });
    }
    @Test void truncatedHeaderAndInvalidKeyAreRejected() throws Exception {
        Path file = directory.resolve("short.enc"); Files.write(file, new byte[]{1, 2});
        assertThrows(IOException.class, () -> service((byte) 1).openDecrypted(file));
        assertThrows(IllegalStateException.class, () -> new FileEncryptionService("invalid"));
    }
}
