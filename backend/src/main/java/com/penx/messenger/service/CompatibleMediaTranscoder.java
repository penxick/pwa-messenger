package com.penx.messenger.service;

import com.penx.messenger.exception.BadRequestException;
import org.springframework.core.io.InputStreamResource;
import org.springframework.core.io.Resource;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/** Bounded on-demand conversion. No derived cleartext or persistent representation is kept. */
public final class CompatibleMediaTranscoder {
    private static final long MAX_BYTES = 100L * 1024 * 1024;
    private static final Semaphore SLOTS = new Semaphore(2);
    private static final long PROCESS_START = ProcessHandle.current().info().startInstant().orElseThrow().toEpochMilli();

    public CompatibleMediaTranscoder() { cleanupAbandoned(); }

    public Resource convert(java.util.function.Supplier<Resource> original, boolean video, long size) {
        if (size <= 0 || size > MAX_BYTES) throw new BadRequestException("Медиа слишком велико для преобразования");
        if (!SLOTS.tryAcquire()) throw new BadRequestException("Обработка медиа занята, попробуйте позже");
        Path dir = null;
        try {
            dir = Files.createTempDirectory("penx-compatible-" + ProcessHandle.current().pid() + "-" + PROCESS_START + "-",
                java.nio.file.attribute.PosixFilePermissions.asFileAttribute(java.nio.file.attribute.PosixFilePermissions.fromString("rwx------")));
            Path input = dir.resolve("input"), output = dir.resolve("output.mp4");
            try (InputStream in = original.get().getInputStream(); OutputStream out = Files.newOutputStream(input)) {
                byte[] buffer = new byte[65536]; long total = 0; int n;
                while ((n = in.read(buffer)) != -1) { total += n; if (total > MAX_BYTES) throw new IOException("input too large"); out.write(buffer, 0, n); }
            }
            String format = detectFormat(input);
            double duration = duration(input, format);
            if (Double.isFinite(duration) && !(duration > 0 && duration <= 600)) throw new IOException("invalid duration");
            var command = new java.util.ArrayList<>(java.util.List.of("ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-xerror", "-max_alloc", "67108864", "-protocol_whitelist", "file,pipe", "-threads", "1", "-max_pixels", "20736000", "-f", format, "-i", input.toString()));
            if (video) command.addAll(java.util.List.of("-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=w='min(960,iw)':h='min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30", "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "baseline", "-level", "3.1", "-pix_fmt", "yuv420p", "-threads", "1"));
            else command.addAll(java.util.List.of("-map", "0:a:0", "-vn"));
            command.addAll(java.util.List.of("-c:a", "aac", "-b:a", "128k", "-t", "601", "-movflags", "+faststart", "-fs", Long.toString(MAX_BYTES), "-y", output.toString()));
            run(command, 90);
            double produced = duration(output, "mov");
            if (Files.size(output) < 128 || !Double.isFinite(produced) || produced <= 0 || produced > 600 || (Double.isFinite(duration) && produced + Math.max(1, duration * .05) < duration)) throw new IOException("incomplete output");
            Files.deleteIfExists(input);
            Path cleanupDir = dir;
            InputStream stream = new FilterInputStream(Files.newInputStream(output)) {
                private boolean closed;
                @Override public void close() throws IOException {
                    if (closed) return;
                    closed = true;
                    try { super.close(); } finally { cleanup(cleanupDir); SLOTS.release(); }
                }
            };
            return new InputStreamResource(stream);
        } catch (Exception ex) {
            cleanup(dir); SLOTS.release();
            throw new BadRequestException("Не удалось подготовить совместимую версию медиа");
        }
    }

    private static String detectFormat(Path path) throws IOException {
        byte[] b; try (InputStream in = Files.newInputStream(path)) { b = in.readNBytes(12); }
        if (b.length >= 8 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p') return "mov";
        if (b.length >= 4 && (b[0] & 255) == 0x1a && (b[1] & 255) == 0x45 && (b[2] & 255) == 0xdf && (b[3] & 255) == 0xa3) return "matroska,webm";
        if (b.length >= 4 && b[0] == 'O' && b[1] == 'g' && b[2] == 'g' && b[3] == 'S') return "ogg";
        if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'A' && b[10] == 'V' && b[11] == 'E') return "wav";
        if (b.length >= 3 && b[0] == 'I' && b[1] == 'D' && b[2] == '3') return "mp3";
        if (b.length >= 2 && (b[0] & 255) == 0xff && (b[1] & 0xf6) == 0xf0) return "aac";
        if (b.length >= 2 && (b[0] & 255) == 0xff && (b[1] & 0xe0) == 0xe0) return "mp3";
        throw new IOException("unsupported container");
    }
    private static double duration(Path path, String format) throws Exception {
        Process p = limited(java.util.List.of("ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-f", format, "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path.toString())).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        if (!p.waitFor(10, TimeUnit.SECONDS)) { p.destroyForcibly(); p.waitFor(); throw new IOException("probe timeout"); }
        if (p.exitValue() != 0) throw new IOException("probe failed");
        try (InputStream in = p.getInputStream()) {
            String value = new String(in.readNBytes(64), StandardCharsets.US_ASCII).trim();
            return "N/A".equals(value) ? Double.NaN : Double.parseDouble(value);
        }
    }
    private static void run(java.util.List<String> command, int seconds) throws Exception {
        Process p = limited(command).redirectError(ProcessBuilder.Redirect.DISCARD).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        if (!p.waitFor(seconds, TimeUnit.SECONDS)) { p.destroyForcibly(); p.waitFor(); throw new IOException("timeout"); }
        if (p.exitValue() != 0) throw new IOException("conversion failed");
    }
    private static ProcessBuilder limited(java.util.List<String> command) throws IOException {
        if (!System.getProperty("os.name", "").toLowerCase(java.util.Locale.ROOT).contains("linux")) throw new IOException("media sandbox unavailable");
        var args = new java.util.ArrayList<>(java.util.List.of("/bin/sh", "-c", "ulimit -v 1048576 || exit 1; exec \"$@\"", "penx-media"));
        args.addAll(command);
        return new ProcessBuilder(args);
    }
    private static void cleanup(Path dir) {
        if (dir == null) return;
        try (var files = Files.list(dir)) { files.forEach(path -> { try { Files.deleteIfExists(path); } catch (IOException ignored) {} }); }
        catch (IOException ignored) {}
        try { Files.deleteIfExists(dir); } catch (IOException ignored) {}
    }
    private static void cleanupAbandoned() {
        Path temp = Path.of(System.getProperty("java.io.tmpdir"));
        try (var paths = Files.list(temp)) {
            paths.filter(path -> Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)).forEach(path -> {
                var match = java.util.regex.Pattern.compile("penx-compatible-(\\d+)-(\\d+)-\\d+").matcher(path.getFileName().toString());
                if (!match.matches()) return;
                try {
                    long pid = Long.parseLong(match.group(1)), started = Long.parseLong(match.group(2));
                    var process = ProcessHandle.of(pid);
                    if (process.isPresent() && process.get().isAlive()) {
                        var currentStart = process.get().info().startInstant();
                        if (currentStart.isEmpty() || Math.abs(currentStart.get().toEpochMilli() - started) < 3000) return;
                    }
                    cleanup(path);
                } catch (RuntimeException ignored) { /* Do not delete an ambiguous directory. */ }
            });
        } catch (IOException ignored) { /* A stale directory remains private until cleanup is possible. */ }
    }
}
