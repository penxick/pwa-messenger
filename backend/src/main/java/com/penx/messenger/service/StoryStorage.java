package com.penx.messenger.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.*;
import java.util.UUID;

/** Story ciphertext is isolated from message attachments and named only by the server. */
@Component
public class StoryStorage {
    private final Path directory;
    private final FileEncryptionService encryption;

    public StoryStorage(@Value("${app.files.upload-directory:uploads}") String root, FileEncryptionService encryption) throws IOException {
        this.directory = Path.of(root).toAbsolutePath().normalize().resolve("stories");
        this.encryption = encryption;
        Files.createDirectories(directory);
    }

    public String store(MultipartFile file) throws IOException {
        return store(file.getInputStream());
    }

    public String store(byte[] bytes) throws IOException { return store(new java.io.ByteArrayInputStream(bytes)); }

    private String store(InputStream input) throws IOException {
        String name = UUID.randomUUID() + ".enc";
        encryption.encrypt(input, resolve(name));
        return name;
    }

    public InputStream open(String name) throws IOException { return encryption.openDecrypted(resolve(name)); }

    public void delete(String name) throws IOException { Files.deleteIfExists(resolve(name)); }

    private Path resolve(String name) {
        if (name == null || !name.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.enc"))
            throw new IllegalArgumentException("Invalid story storage name");
        return directory.resolve(name);
    }
}
