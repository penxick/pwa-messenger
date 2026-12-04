package com.penx.messenger.service;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Iterator;

/** Best-effort bounded preview; the original remains the authoritative upload. */
public final class AvatarPreview {
    private static final int EDGE = 320;
    private static final int MAX_BYTES = 20 * 1024 * 1024;
    private static final long MAX_PIXELS = 100_000_000L;
    private static final int MAX_DIMENSION = 16_384;
    private AvatarPreview() {}
    public record Result(byte[] bytes, String contentType) {}

    public static Result create(byte[] original, String contentType) {
        Result fallback = new Result(original, contentType);
        if (original == null || original.length == 0 || original.length > MAX_BYTES) return fallback;
        boolean png = "image/png".equalsIgnoreCase(contentType);
        boolean jpeg = "image/jpeg".equalsIgnoreCase(contentType);
        if (!png && !jpeg) return fallback;
        if (png ? !safePng(original) : !safeJpeg(original)) return fallback;
        // Explicit memory stream avoids ImageIO's configurable disk-backed cache.
        try (ImageInputStream input = new javax.imageio.stream.MemoryCacheImageInputStream(new ByteArrayInputStream(original))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) return fallback;
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                if (!(png ? "png" : "JPEG").equalsIgnoreCase(reader.getFormatName())) return fallback;
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || Math.max(width, height) > MAX_DIMENSION
                        || (long) width * height > MAX_PIXELS || Math.max(width, height) <= EDGE) return fallback;
                int sample = Math.max(1, Math.max(width, height) / EDGE);
                var params = reader.getDefaultReadParam();
                params.setSourceSubsampling(sample, sample, 0, 0);
                BufferedImage decoded = reader.read(0, params);
                if (decoded == null) return fallback;
                double scale = (double) EDGE / Math.max(width, height);
                int targetWidth = Math.max(1, (int) Math.round(width * scale));
                int targetHeight = Math.max(1, (int) Math.round(height * scale));
                BufferedImage preview = new BufferedImage(targetWidth, targetHeight,
                        png ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
                var graphics = preview.createGraphics();
                try {
                    graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                    graphics.drawImage(decoded, 0, 0, targetWidth, targetHeight, null);
                } finally { graphics.dispose(); decoded.flush(); }
                try (var output = new ByteArrayOutputStream();
                     var imageOutput = new javax.imageio.stream.MemoryCacheImageOutputStream(output)) {
                    if (!ImageIO.write(preview, png ? "png" : "jpeg", imageOutput)) return fallback;
                    imageOutput.flush();
                    byte[] bytes = output.toByteArray();
                    return bytes.length < original.length ? new Result(bytes, contentType) : fallback;
                } finally { preview.flush(); }
            } finally { reader.dispose(); }
        } catch (java.io.IOException | RuntimeException failure) { return fallback; }
    }

    private static boolean safePng(byte[] b) {
        byte[] signature = {(byte)137,80,78,71,13,10,26,10};
        if (b.length < 8) return false;
        for (int i = 0; i < 8; i++) if (b[i] != signature[i]) return false;
        int position = 8;
        while (position <= b.length - 12) {
            long length = ((b[position] & 255L) << 24) | ((b[position+1] & 255L) << 16)
                    | ((b[position+2] & 255L) << 8) | (b[position+3] & 255L);
            if (length > b.length - position - 12L) return false;
            if (b[position+4] == 'a' && b[position+5] == 'c' && b[position+6] == 'T' && b[position+7] == 'L') return false;
            // Preserve embedded colour profiles and PNG EXIF orientation unchanged.
            if (b[position+4] == 'i' && b[position+5] == 'C' && b[position+6] == 'C' && b[position+7] == 'P') return false;
            if (b[position+4] == 'e' && b[position+5] == 'X' && b[position+6] == 'I' && b[position+7] == 'f') return false;
            if (b[position+4] == 'I' && b[position+5] == 'E' && b[position+6] == 'N' && b[position+7] == 'D') return length == 0 && position + 12 == b.length;
            position += (int) length + 12;
        }
        return false;
    }

    private static boolean safeJpeg(byte[] b) {
        if (b.length < 4 || (b[0] & 255) != 255 || (b[1] & 255) != 216) return false;
        int position = 2;
        while (position < b.length) {
            if ((b[position++] & 255) != 255) return false;
            while (position < b.length && (b[position] & 255) == 255) position++;
            if (position >= b.length) return false;
            int marker = b[position++] & 255;
            if (marker == 0xDA) return true;
            // APP1 may contain EXIF; APP2 may contain ICC or multiple-picture metadata.
            if (marker == 0xE1 || marker == 0xE2 || marker == 0xD9 || marker == 0) return false;
            if (marker == 1 || (marker >= 0xD0 && marker <= 0xD7)) continue;
            if (position > b.length - 2) return false;
            int length = ((b[position] & 255) << 8) | (b[position+1] & 255);
            if (length < 2 || length > b.length - position) return false;
            position += length;
        }
        return false;
    }
}
