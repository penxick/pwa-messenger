package com.penx.messenger.service;

import com.penx.messenger.exception.BadRequestException;
import org.springframework.web.multipart.MultipartFile;
import javax.imageio.ImageIO;
import java.io.*;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/** Bounded media inspection, before media is made available to story viewers. */
final class StoryMediaValidator {
    static final long MAX_BYTES = 25L * 1024 * 1024;
    private static final Semaphore PROBES = new Semaphore(2);
    private StoryMediaValidator() {}

    static String validate(MultipartFile file) throws IOException {
        if (file == null || file.isEmpty() || file.getSize() > MAX_BYTES)
            throw new BadRequestException("Файл истории пуст или превышает 25 МБ");
        byte[] header;
        try (var input = file.getInputStream()) { header = input.readNBytes(16); }
        if (header.length >= 3 && (header[0] & 255) == 255 && (header[1] & 255) == 216 && (header[2] & 255) == 255)
            return image(file, "image/jpeg");
        if (header.length >= 8 && java.util.Arrays.equals(java.util.Arrays.copyOf(header, 8), new byte[]{(byte)137,80,78,71,13,10,26,10}))
            return image(file, "image/png");
        String type = null;
        if (header.length >= 12 && header[4] == 'f' && header[5] == 't' && header[6] == 'y' && header[7] == 'p') type = "video/mp4";
        if (header.length >= 4 && (header[0] & 255) == 0x1a && (header[1] & 255) == 0x45 && (header[2] & 255) == 0xdf && (header[3] & 255) == 0xa3) type = "video/webm";
        if (type == null) throw new BadRequestException("Неподдерживаемый формат истории");
        probeVideo(file, type);
        return type;
    }

    private static String image(MultipartFile file, String type) throws IOException {
        try (var input = ImageIO.createImageInputStream(file.getInputStream())) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new BadRequestException("Повреждённое изображение");
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                long pixels = (long) reader.getWidth(0) * reader.getHeight(0);
                if (pixels <= 0 || pixels > 20_000_000) throw new BadRequestException("Размер изображения недопустим");
            } finally { reader.dispose(); }
        }
        return type;
    }

    private static void probeVideo(MultipartFile file, String type) throws IOException {
        if (!PROBES.tryAcquire()) throw new BadRequestException("Проверка видео занята, попробуйте позже");
        Process p = null;
        java.nio.file.Path spool = null;
        try {
            spool = PrivateSpool.create(java.nio.file.Path.of(System.getProperty("java.io.tmpdir")));
            try (var input=file.getInputStream(); var output=java.nio.file.Files.newOutputStream(spool)) {
                byte[] buffer=new byte[65536]; long total=0; int n;
                while ((n=input.read(buffer))!=-1) { total+=n; if (total>MAX_BYTES) throw new IOException("input too large"); output.write(buffer,0,n); }
            }
            var command = new java.util.ArrayList<>(java.util.List.of("ffprobe", "-v", "error", "-max_alloc", "67108864", "-protocol_whitelist", "file,pipe"));
            if ("video/mp4".equals(type)) command.addAll(java.util.List.of("-enable_drefs", "0", "-f", "mov"));
            else command.addAll(java.util.List.of("-f", "matroska,webm"));
            command.addAll(java.util.List.of("-show_entries", "format=duration:stream=codec_type", "-of", "default=noprint_wrappers=1", spool.toString()));
            p = new ProcessBuilder(command)
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if (!p.waitFor(15, TimeUnit.SECONDS)) throw new IOException("video probe timeout");
            String output = new String(p.getInputStream().readNBytes(4096), java.nio.charset.StandardCharsets.UTF_8);
            if (p.exitValue() != 0 || !output.contains("codec_type=video")) throw new BadRequestException("Повреждённое видео");
            double duration = Double.NaN;
            for (String line : output.split("\\R")) if (line.startsWith("duration=")) {
                try { duration = Double.parseDouble(line.substring(9)); } catch (NumberFormatException ignored) { }
            }
            if (!Double.isFinite(duration) || duration <= 0 || duration > 60) throw new BadRequestException("Длительность видео должна быть не более 60 секунд");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt(); throw new IOException("video probe interrupted", ex);
        } finally {
            if (p != null && p.isAlive()) p.destroyForcibly();
            PROBES.release();
            if (spool != null) java.nio.file.Files.deleteIfExists(spool);
        }
    }
}
