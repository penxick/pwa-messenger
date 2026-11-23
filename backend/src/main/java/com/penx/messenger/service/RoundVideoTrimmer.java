package com.penx.messenger.service;

import com.penx.messenger.exception.BadRequestException;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;
import java.io.*;
import java.nio.file.*;
import java.util.Locale;
import java.util.concurrent.*;

@Component
public class RoundVideoTrimmer {
    private final Semaphore slots = new Semaphore(2);

    public Result trim(MultipartFile input, double start, double end) {
        if (input == null || input.isEmpty() || input.getSize() > 90L * 1024 * 1024 ||
            input.getOriginalFilename() == null || !input.getOriginalFilename().toLowerCase(Locale.ROOT).startsWith("round-video.") ||
            !Double.isFinite(start) || !Double.isFinite(end) || start < 0 || end <= start || end > 3600)
            throw new BadRequestException("Некорректные границы видеосообщения");
        if (!slots.tryAcquire()) throw new BadRequestException("Обработка видео занята, попробуйте позже");
        Path dir = null;
        try {
            dir = Files.createTempDirectory("penx-trim-");
            Path src = dir.resolve("input"), output = dir.resolve("output.mp4"), poster = dir.resolve("poster.jpg");
            try (InputStream in = input.getInputStream()) { Files.copy(in, src); }
            byte[] header;
            try (InputStream in = Files.newInputStream(src)) { header = in.readNBytes(12); }
            String format = header.length >= 8 && header[4] == 'f' && header[5] == 't' && header[6] == 'y' && header[7] == 'p' ? "mov" :
                header.length >= 4 && (header[0] & 255) == 0x1a && (header[1] & 255) == 0x45 && (header[2] & 255) == 0xdf && (header[3] & 255) == 0xa3 ? "matroska,webm" : null;
            if (format == null) throw new BadRequestException("Неподдерживаемый формат видеосообщения");
            run("ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-xerror", "-protocol_whitelist", "file,pipe", "-ss", Double.toString(start), "-f", format, "-i", src.toString(), "-t", Double.toString(end - start), "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", "-fs", "94371840", "-y", output.toString());
            if (!Files.isRegularFile(output) || Files.size(output) < 1024) throw new BadRequestException("Не удалось обрезать видео");
            double actualDuration = probeDuration(output);
            if (actualDuration <= 0 || actualDuration + Math.max(0.75, (end - start) * 0.1) < end - start)
                throw new BadRequestException("Выбранный фрагмент выходит за пределы видео");
            boolean flipped = input.getOriginalFilename().toLowerCase(Locale.ROOT).startsWith("round-video.flip.");
            run("ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file,pipe", "-ss", Double.toString(Math.min(0.25, actualDuration / 4)), "-i", output.toString(), "-frames:v", "1", "-vf", (flipped ? "hflip," : "") + "scale=320:320:force_original_aspect_ratio=increase,crop=320:320", "-y", poster.toString());
            String name = flipped ? "round-video.flip.mp4" : "round-video.mp4";
            return new Result(dir, new DiskFile(output, name, "video/mp4"), new DiskFile(poster, "poster.jpg", "image/jpeg"));
        } catch (BadRequestException e) { cleanup(dir); throw e; }
        catch (Exception e) { cleanup(dir); throw new BadRequestException("Не удалось обрезать видеосообщение"); }
        finally { slots.release(); }
    }
    private static void run(String... command) throws Exception {
        Process process = new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.DISCARD).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        if (!process.waitFor(90, TimeUnit.SECONDS)) { process.destroyForcibly(); process.waitFor(); throw new IOException("timeout"); }
        if (process.exitValue() != 0) throw new IOException("ffmpeg failed");
    }
    private static double probeDuration(Path output) throws Exception {
        Process process = new ProcessBuilder("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", output.toString())
            .redirectError(ProcessBuilder.Redirect.DISCARD).start();
        if (!process.waitFor(10, TimeUnit.SECONDS)) { process.destroyForcibly(); process.waitFor(); throw new IOException("probe timeout"); }
        if (process.exitValue() != 0) throw new IOException("probe failed");
        try (InputStream stream = process.getInputStream()) { return Double.parseDouble(new String(stream.readNBytes(64), java.nio.charset.StandardCharsets.US_ASCII).trim()); }
    }
    private static void cleanup(Path dir) {
        if (dir == null) return;
        try (var files = Files.list(dir)) { files.forEach(path -> { try { Files.deleteIfExists(path); } catch (IOException ignored) {} }); }
        catch (IOException ignored) {}
        try { Files.deleteIfExists(dir); } catch (IOException ignored) {}
    }
    public record Result(Path directory, MultipartFile file, MultipartFile poster) implements AutoCloseable {
        @Override public void close() { cleanup(directory); }
    }
    private record DiskFile(Path path, String filename, String contentType) implements MultipartFile {
        public String getName() { return "file"; }
        public String getOriginalFilename() { return filename; }
        public String getContentType() { return contentType; }
        public boolean isEmpty() { return getSize() == 0; }
        public long getSize() { try { return Files.size(path); } catch (IOException e) { return 0; } }
        public byte[] getBytes() throws IOException { return Files.readAllBytes(path); }
        public InputStream getInputStream() throws IOException { return Files.newInputStream(path); }
        public void transferTo(File dest) throws IOException { Files.copy(path, dest.toPath(), StandardCopyOption.REPLACE_EXISTING); }
    }
}
