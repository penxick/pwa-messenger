package com.penx.messenger.service;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

class PreviewFlightTest {
    @Test void overlappingSameKeySharesFailureAndRemovesFlightForRetry() throws Exception {
        var opened = new AtomicInteger();
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var failure = new IllegalStateException("Synthetic authenticated-source failure");
        try (var executor = Executors.newFixedThreadPool(2)) {
            var owner = executor.submit(() -> AttachmentPreview.create("same", 200000L, () -> {
                opened.incrementAndGet(); started.countDown();
                try { assertTrue(release.await(3, TimeUnit.SECONDS)); } catch (InterruptedException e) { throw new RuntimeException(e); }
                throw failure;
            }, "image/png"));
            try {
                assertTrue(started.await(3, TimeUnit.SECONDS));
                var thread = new AtomicReference<Thread>();
                var waiting = executor.submit(() -> { thread.set(Thread.currentThread()); return AttachmentPreview.create("same", 200000L, () -> {
                    opened.incrementAndGet(); throw new AssertionError("Duplicate source opened");
                }, "image/png"); });
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2);
                while (!waiting.isDone() && (thread.get() == null || thread.get().getState() != Thread.State.TIMED_WAITING)
                    && System.nanoTime() < deadline) Thread.onSpinWait();
                assertFalse(waiting.isDone(), "Follower should wait, not open a duplicate source");
                assertEquals(Thread.State.TIMED_WAITING, thread.get().getState());
                release.countDown();
                assertSame(failure, assertThrows(ExecutionException.class, () -> owner.get(3, TimeUnit.SECONDS)).getCause());
                assertSame(failure, assertThrows(ExecutionException.class, () -> waiting.get(3, TimeUnit.SECONDS)).getCause());
                assertEquals(1, opened.get());
            } finally { release.countDown(); }
        }
        var retry = new AtomicInteger();
        assertNull(AttachmentPreview.create("same", 200000L, () -> { retry.incrementAndGet(); return new ByteArrayResource(new byte[0]); }, "image/png"));
        assertEquals(1, retry.get());
    }
}
