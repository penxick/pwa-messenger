package com.penx.messenger.service;

import com.penx.messenger.enums.AttachmentType;
import org.springframework.core.io.Resource;

import java.io.IOException;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;

/** Bounded, best-effort derived representation; callers stream the original on fallback. */
public final class AttachmentPreview {
    private static final int MIN_BYTES = 128 * 1024;
    private static final int MAX_BYTES = 8 * 1024 * 1024;
    private static final int MAX_PREVIEW_BYTES = 512 * 1024;
    private static final Semaphore SLOTS = new Semaphore(2);
    private static final PreviewFlights FLIGHTS = new PreviewFlights(8, 250);

    private AttachmentPreview() {}

    public static AvatarPreview.Result create(String storedName, Long size, Supplier<Resource> source, String contentType) {
        return FLIGHTS.share(new PreviewFlights.Key(storedName, contentType, size), () -> create(source, contentType));
    }

    public static boolean eligible(AttachmentType type, String contentType, Long size) {
        return type == AttachmentType.IMAGE && size != null && size >= MIN_BYTES && size <= MAX_BYTES
            && ("image/png".equalsIgnoreCase(contentType) || "image/jpeg".equalsIgnoreCase(contentType));
    }

    /** Returns only a smaller preview, never the buffered original; null means use the original stream. */
    public static AvatarPreview.Result create(Supplier<Resource> source, String contentType) {
        // Do not spend decryption/read/CPU work on an optional representation when both slots are busy.
        if (!SLOTS.tryAcquire()) return null;
        try {
            byte[] original;
            try (var input = source.get().getInputStream()) {
                original = input.readNBytes(MAX_BYTES + 1);
            }
            if (original.length < MIN_BYTES || original.length > MAX_BYTES) return null;
            var result = AvatarPreview.create(original, contentType);
            return result.bytes().length < original.length && result.bytes().length <= MAX_PREVIEW_BYTES
                && preservesDisplayAspect(original, result.bytes())
                ? result : null;
        } catch (IOException failure) {
            return null;
        } finally {
            SLOTS.release();
        }
    }

    private static boolean preservesDisplayAspect(byte[] original, byte[] preview) throws IOException {
        int[] source = dimensions(original), reduced = dimensions(preview);
        // Integer thumbnail dimensions can distort extreme portraits. Keep the
        // original when the height at a 320px display width would change by >1px.
        return source != null && reduced != null && Math.abs(320.0 * source[1] / source[0]
            - 320.0 * reduced[1] / reduced[0]) <= 1.0;
    }

    private static int[] dimensions(byte[] bytes) throws IOException {
        try (var input = new javax.imageio.stream.MemoryCacheImageInputStream(new java.io.ByteArrayInputStream(bytes))) {
            var readers = javax.imageio.ImageIO.getImageReaders(input);
            if (!readers.hasNext()) return null;
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                return width > 0 && height > 0 ? new int[]{width, height} : null;
            } finally { reader.dispose(); }
        }
    }
}
