package com.penx.messenger.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Cipher;
import javax.crypto.CipherInputStream;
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

    public FileEncryptionService(@Value("${app.files.encryption-key-base64}") String encodedKey) {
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

    /** Caller must close the returned stream. Data is authenticated when fully read. */
    public InputStream openDecrypted(Path encryptedFile) throws IOException {
        InputStream in = Files.newInputStream(encryptedFile);
        try {
            byte[] header = in.readNBytes(HEADER.length);
            byte[] iv = in.readNBytes(IV_SIZE);
            if (!Arrays.equals(header, HEADER) || iv.length != IV_SIZE) {
                throw new IOException("Invalid encrypted attachment header");
            }
            return new CipherInputStream(in, cipher(Cipher.DECRYPT_MODE, iv));
        } catch (GeneralSecurityException | IOException exception) {
            in.close();
            throw new IOException("Cannot decrypt attachment", exception);
        }
    }
}
