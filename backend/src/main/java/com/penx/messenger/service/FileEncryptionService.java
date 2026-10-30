package com.penx.messenger.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Cipher;
import javax.crypto.CipherOutputStream;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

/** Server-side AES-256-GCM encryption for newly uploaded attachments. */
@Service
public class FileEncryptionService {
    private static final byte[] HEADER = "PENXENC1".getBytes(StandardCharsets.US_ASCII);
    private static final int IV_SIZE = 12;
    private static final int TAG_BITS = 128;
    private final SecureRandom random = new SecureRandom();
    private final SecretKeySpec key;
    private final int maxStreams;
    private final long maxSpoolBytes;
    private int activeStreams;
    private long reservedBytes;

    public FileEncryptionService(String encodedKey) {
        this(encodedKey, 8, 512L * 1024 * 1024);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public FileEncryptionService(@Value("${app.files.encryption-key-base64}") String encodedKey,
            @Value("${app.files.max-decrypted-streams:8}") int maxStreams,
            @Value("${app.files.max-decrypted-bytes:536870912}") long maxSpoolBytes) {
        if (maxStreams < 1 || maxSpoolBytes < 1) throw new IllegalArgumentException("Invalid decryption limits");
        this.maxStreams = maxStreams;
        this.maxSpoolBytes = maxSpoolBytes;
        try {
            byte[] decoded = Base64.getDecoder().decode(encodedKey);
            if (decoded.length != 32) {
                throw new IllegalArgumentException("FILE_ENCRYPTION_KEY_BASE64 must contain exactly 32 random bytes in Base64");
            }
            this.key = new SecretKeySpec(decoded, "AES");
            Arrays.fill(decoded, (byte) 0);
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("Invalid or missing file encryption key", exception);
        }
    }

    private Cipher cipher(int mode, byte[] iv) throws GeneralSecurityException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(mode, key, new GCMParameterSpec(TAG_BITS, iv));
        return cipher;
    }

    public void encrypt(InputStream plaintext, Path destination) throws IOException {
        byte[] iv = new byte[IV_SIZE];
        random.nextBytes(iv);
        boolean created = false;
        try (InputStream in = plaintext;
             OutputStream out = Files.newOutputStream(destination, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
            created = true;
            out.write(HEADER);
            out.write(iv);
            try (CipherOutputStream encryptedOut = new CipherOutputStream(out, cipher(Cipher.ENCRYPT_MODE, iv))) {
                in.transferTo(encryptedOut);
            }
        } catch (GeneralSecurityException exception) {
            if (created) Files.deleteIfExists(destination);
            throw new IOException("Failed to initialize encryption", exception);
        } catch (IOException exception) {
            if (created) Files.deleteIfExists(destination);
            throw exception;
        }
    }

    /** Authenticate completely before exposing plaintext. Closing the stream deletes the spool. */
    public InputStream openDecrypted(Path encryptedFile) throws IOException {
        long reservation = Files.size(encryptedFile);
        reserve(reservation);
        boolean transferred = false;
        Path spool = null;
        java.nio.channels.FileChannel channel = null;
        try {
          try (InputStream in = Files.newInputStream(encryptedFile)) {
            byte[] header = in.readNBytes(HEADER.length);
            byte[] iv = in.readNBytes(IV_SIZE);
            if (!Arrays.equals(header, HEADER) || iv.length != IV_SIZE) {
                throw new IOException("Invalid encrypted attachment header");
            }
            // Explicit local provider: do not change the provider order used by Web Push.
            Cipher decrypt = Cipher.getInstance("AES/GCM/NoPadding", new org.bouncycastle.jce.provider.BouncyCastleProvider());
            decrypt.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            var attributes = java.nio.file.FileSystems.getDefault().supportedFileAttributeViews().contains("posix")
                ? new java.nio.file.attribute.FileAttribute<?>[]{java.nio.file.attribute.PosixFilePermissions.asFileAttribute(java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))}
                : new java.nio.file.attribute.FileAttribute<?>[0];
            spool = Files.createTempFile("penx-decrypted-", ".tmp", attributes);
            channel = java.nio.channels.FileChannel.open(spool, StandardOpenOption.READ, StandardOpenOption.WRITE, StandardOpenOption.DELETE_ON_CLOSE);
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = in.read(buffer)) != -1) {
                byte[] plain = decrypt.update(buffer, 0, count);
                writePlain(channel, plain, reservation);
            }
            writePlain(channel, decrypt.doFinal(), reservation); // Authenticate before returning a stream.
          }
            channel.position(0);
            InputStream authenticated = new java.io.FilterInputStream(java.nio.channels.Channels.newInputStream(channel)) {
                private boolean closed;
                @Override public synchronized void close() throws IOException {
                    if (closed) return;
                    closed = true;
                    try { super.close(); } finally { release(reservation); }
                }
            };
            channel = null; // Ownership transfers to the returned stream.
            transferred = true;
            return authenticated;
        } catch (GeneralSecurityException | IOException | RuntimeException exception) {
            if (channel != null) try { channel.close(); } catch (IOException cleanup) { exception.addSuppressed(cleanup); }
            if (spool != null) try { Files.deleteIfExists(spool); } catch (IOException cleanup) { exception.addSuppressed(cleanup); }
            throw new IOException("Cannot decrypt attachment", exception);
        } finally {
            if (!transferred) release(reservation);
        }
    }

    private synchronized void reserve(long bytes) {
        if (activeStreams >= maxStreams || bytes > maxSpoolBytes - reservedBytes) {
            throw new com.penx.messenger.exception.AttachmentCapacityException();
        }
        activeStreams++;
        reservedBytes += bytes;
    }

    private synchronized void release(long bytes) {
        activeStreams--;
        reservedBytes -= bytes;
    }

    private static void writePlain(java.nio.channels.FileChannel channel, byte[] plain, long limit) throws IOException {
        if (plain == null) return;
        try {
            if (plain.length > limit - channel.position()) throw new IOException("Attachment changed during decryption");
            var buffer = java.nio.ByteBuffer.wrap(plain);
            while (buffer.hasRemaining()) channel.write(buffer);
        } finally { Arrays.fill(plain, (byte) 0); }
    }
}
