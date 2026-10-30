package com.penx.messenger;

import com.penx.messenger.service.FileEncryptionService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.*;
import java.nio.file.*;
import java.util.Base64;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

class AttachmentProcessTest {
    @TempDir Path directory;

    @Test void forcedJvmTerminationRemovesOpenPlaintextSpool() throws Exception {
        Path spoolDirectory = Files.createDirectory(directory.resolve("spool"));
        Path ciphertext = directory.resolve("fixture.enc");
        Path javaExecutable = Path.of(System.getProperty("java.home"), "bin",
            System.getProperty("os.name").startsWith("Windows") ? "java.exe" : "java");
        String classpath = System.getProperty("surefire.test.class.path", System.getProperty("java.class.path"));
        Process child = new ProcessBuilder(javaExecutable.toString(), "-Xmx64m",
            "-Djava.io.tmpdir=" + spoolDirectory, "-cp", classpath,
            Worker.class.getName(), ciphertext.toString()).redirectErrorStream(true).start();
        try (var executor = Executors.newSingleThreadExecutor()) {
            try {
                var ready = executor.submit(() -> new BufferedReader(new InputStreamReader(child.getInputStream())).readLine());
                assertEquals("READY", ready.get(20, TimeUnit.SECONDS), "Child must hold an authenticated plaintext stream open");
                assertTrue(child.isAlive());
                child.destroyForcibly();
                assertTrue(child.waitFor(10, TimeUnit.SECONDS), "Child did not terminate");
                var leftovers = java.util.List.<String>of();
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                do {
                    try (var paths = Files.list(spoolDirectory)) {
                        leftovers = paths.map(path -> path.getFileName().toString()).toList();
                    }
                    if (leftovers.isEmpty()) break;
                    Thread.sleep(50);
                } while (System.nanoTime() < deadline);
                assertTrue(leftovers.isEmpty(), "Files after forced process termination: " + leftovers);
                assertTrue(Files.size(ciphertext) > 0, "Encrypted fixture must survive");
            } finally {
                child.destroyForcibly();
                child.waitFor(10, TimeUnit.SECONDS);
            }
        }
    }

    public static class Worker {
        public static void main(String[] args) throws Exception {
            var encryption = new FileEncryptionService(Base64.getEncoder().encodeToString(new byte[32]));
            Path ciphertext = Path.of(args[0]);
            encryption.encrypt(new ByteArrayInputStream(new byte[1024 * 1024]), ciphertext);
            try (var input = encryption.openDecrypted(ciphertext)) {
                if (input.read() != 0) throw new IOException("Invalid fixture plaintext");
                System.out.println("READY");
                System.out.flush();
                System.in.read(); // Parent kills this JVM while the stream remains open.
            }
        }
    }
}
