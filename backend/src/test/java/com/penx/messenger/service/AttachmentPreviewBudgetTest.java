package com.penx.messenger.service;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.InputStreamResource;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Random;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class AttachmentPreviewBudgetTest {
    @Test void busyPreviewDoesNotOpenAnotherSourceAndReadFailuresReleaseBothSlots() throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            assertTwoSlotsAndFailureCleanup(executor);
            // Reaching both blocked reads again proves both permits survived the failures.
            assertTwoSlotsAndFailureCleanup(executor);
        } finally {
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(5, TimeUnit.SECONDS), "Preview workers must terminate");
            executor.close();
        }
    }

    @Test void actualByteLimitStopsReadingAndClosesSourceWithoutReturningOriginalArray() {
        var bytesRead = new AtomicInteger();
        var closed = new AtomicBoolean();
        int availableBytes = 8 * 1024 * 1024 + 4096;
        var source = new InputStream() {
            @Override public int read() {
                if (bytesRead.get() == availableBytes) return -1;
                bytesRead.incrementAndGet();
                return 0;
            }
            @Override public int read(byte[] bytes, int offset, int length) {
                if (length == 0) return 0;
                int count = Math.min(length, availableBytes - bytesRead.get());
                if (count == 0) return -1;
                java.util.Arrays.fill(bytes, offset, offset + count, (byte) 0);
                bytesRead.addAndGet(count);
                return count;
            }
            @Override public void close() { closed.set(true); }
        };
        assertNull(AttachmentPreview.create(() -> new InputStreamResource(source), "image/png"));
        assertEquals(8 * 1024 * 1024 + 1, bytesRead.get(), "Only the limit plus one sentinel byte may be buffered");
        assertTrue(closed.get());
    }

    @Test void unsupportedImageBytesAreClosedAndNeverReturnedAsBufferedFallback() {
        var closed = new AtomicBoolean();
        var source = new ByteArrayInputStream(new byte[128 * 1024]) {
            @Override public void close() throws IOException {
                closed.set(true);
                super.close();
            }
        };
        assertNull(AttachmentPreview.create(() -> new InputStreamResource(source), "image/png"));
        assertTrue(closed.get());
    }

    @Test void successfulPreviewClosesSourceAndReturnsOnlySmallerBoundedBytes() throws Exception {
        byte[] original = png();
        assertTrue(original.length >= 128 * 1024);
        var closed = new AtomicBoolean();
        var source = new ByteArrayInputStream(original) {
            @Override public void close() throws IOException {
                closed.set(true);
                super.close();
            }
        };
        var result = AttachmentPreview.create(() -> new InputStreamResource(source), "image/png");
        assertTrue(closed.get());
        assertNotNull(result);
        assertNotSame(original, result.bytes());
        assertTrue(result.bytes().length < original.length);
        assertTrue(result.bytes().length <= 512 * 1024);
        var decoded = ImageIO.read(new ByteArrayInputStream(result.bytes()));
        try {
            assertEquals(320, decoded.getWidth());
            assertEquals(256, decoded.getHeight());
        } finally { decoded.flush(); }
    }

    private static void assertTwoSlotsAndFailureCleanup(ExecutorService executor) throws Exception {
        var bothReading = new CountDownLatch(2);
        var releaseReads = new CountDownLatch(1);
        var bothClosed = new CountDownLatch(2);
        var first = executor.submit(() -> AttachmentPreview.create(
            () -> new InputStreamResource(blockingFailure(bothReading, releaseReads, bothClosed)), "image/png"));
        var second = executor.submit(() -> AttachmentPreview.create(
            () -> new InputStreamResource(blockingFailure(bothReading, releaseReads, bothClosed)), "image/png"));
        try {
            assertTrue(bothReading.await(5, TimeUnit.SECONDS), "Both available preview slots must be occupied");
            var thirdOpened = new AtomicInteger();
            assertNull(AttachmentPreview.create(() -> {
                thirdOpened.incrementAndGet();
                return new InputStreamResource(new ByteArrayInputStream(new byte[0]));
            }, "image/png"));
            assertEquals(0, thirdOpened.get(), "A busy preview must not open or decrypt another source");
        } finally {
            releaseReads.countDown();
        }
        assertNull(first.get(5, TimeUnit.SECONDS));
        assertNull(second.get(5, TimeUnit.SECONDS));
        assertTrue(bothClosed.await(5, TimeUnit.SECONDS), "Both failed source streams must close");
    }

    private static InputStream blockingFailure(CountDownLatch reading, CountDownLatch release, CountDownLatch closed) {
        return new InputStream() {
            @Override public int read() throws IOException { return failRead(); }
            @Override public int read(byte[] bytes, int offset, int length) throws IOException { return failRead(); }
            private int failRead() throws IOException {
                reading.countDown();
                try {
                    if (!release.await(5, TimeUnit.SECONDS)) throw new IOException("Synthetic source wait timed out");
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new IOException("Synthetic source interrupted", interrupted);
                }
                throw new IOException("Synthetic read failure");
            }
            @Override public void close() { closed.countDown(); }
        };
    }

    private static byte[] png() throws IOException {
        var image = new BufferedImage(500, 400, BufferedImage.TYPE_INT_RGB);
        try {
            var random = new Random(1411);
            for (int y = 0; y < 400; y++) for (int x = 0; x < 500; x++)
                image.setRGB(x, y, random.nextInt(0x1000000));
            var output = new ByteArrayOutputStream();
            assertTrue(ImageIO.write(image, "png", output));
            return output.toByteArray();
        } finally { image.flush(); }
    }
}
