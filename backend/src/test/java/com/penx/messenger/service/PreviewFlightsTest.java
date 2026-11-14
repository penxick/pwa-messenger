package com.penx.messenger.service;

import org.junit.jupiter.api.Test;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

class PreviewFlightsTest {
    private final PreviewFlights.Key key = new PreviewFlights.Key("synthetic", "image/png", 200000L);
    private final AvatarPreview.Result result = new AvatarPreview.Result(new byte[]{1}, "image/png");

    private static void waiting(AtomicReference<Thread> thread, Future<?> future) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (!future.isDone() && (thread.get() == null || thread.get().getState() != Thread.State.TIMED_WAITING)
            && System.nanoTime() < deadline) Thread.onSpinWait();
        assertFalse(future.isDone(), "Follower must wait without computing another result");
        assertEquals(Thread.State.TIMED_WAITING, thread.get().getState());
    }
    private AvatarPreview.Result block(CountDownLatch started, CountDownLatch release) {
        started.countDown();
        try { assertTrue(release.await(5, TimeUnit.SECONDS)); }
        catch (InterruptedException failure) { throw new RuntimeException(failure); }
        return result;
    }

    @Test void boundedFollowersShareSuccessButSequentialRequestsAndDifferentMetadataDoNotCache() throws Exception {
        var flights = new PreviewFlights(1, 4000);
        var started = new CountDownLatch(1); var release = new CountDownLatch(1);
        var thread = new AtomicReference<Thread>();
        try (var executor = Executors.newFixedThreadPool(2)) {
            var owner = executor.submit(() -> flights.share(key, () -> block(started, release)));
            try {
                assertTrue(started.await(3, TimeUnit.SECONDS));
                var follower = executor.submit(() -> { thread.set(Thread.currentThread()); return flights.share(key, () -> { fail("Duplicate computation"); return null; }); });
                waiting(thread, follower);
                assertNull(flights.share(key, () -> { fail("Exhausted follower must not compute"); return null; }));
                for (var other : new PreviewFlights.Key[]{new PreviewFlights.Key("other", "image/png", 200000L),
                        new PreviewFlights.Key("synthetic", "image/jpeg", 200000L), new PreviewFlights.Key("synthetic", "image/png", 300000L)}) {
                    assertSame(result, flights.share(other, () -> result));
                }
                release.countDown();
                assertSame(result, owner.get(3, TimeUnit.SECONDS));
                assertSame(result, follower.get(3, TimeUnit.SECONDS));
            } finally { release.countDown(); }
        }
        var count = new AtomicInteger();
        for (int i = 0; i < 2; i++) assertNull(flights.share(key, () -> { count.incrementAndGet(); return null; }));
        assertEquals(2, count.get(), "Neither success nor null fallback stays cached");
    }

    @Test void timeoutDoesNotCancelOwner() throws Exception {
        var flights = new PreviewFlights(1, 5);
        var started = new CountDownLatch(1); var release = new CountDownLatch(1);
        try (var executor = Executors.newSingleThreadExecutor()) {
            var owner = executor.submit(() -> flights.share(key, () -> block(started, release)));
            try {
                assertTrue(started.await(3, TimeUnit.SECONDS));
                for (int i = 0; i < 2; i++) assertNull(flights.share(key, () -> { fail("Timed-out follower must not compute"); return null; }));
                release.countDown(); assertSame(result, owner.get(3, TimeUnit.SECONDS));
            } finally { release.countDown(); }
        }
    }

    @Test void interruptionRestoresFlagWithoutCancellingOwnerAndWaiterCanBeReused() throws Exception {
        var flights = new PreviewFlights(1, 4000);
        var started = new CountDownLatch(1); var release = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var owner = executor.submit(() -> flights.share(key, () -> block(started, release)));
            try {
                assertTrue(started.await(3, TimeUnit.SECONDS));
                var firstThread = new AtomicReference<Thread>();
                var first = executor.submit(() -> {
                    firstThread.set(Thread.currentThread());
                    assertNull(flights.share(key, () -> { fail("Interrupted follower must not compute"); return null; }));
                    return Thread.currentThread().isInterrupted();
                });
                waiting(firstThread, first); firstThread.get().interrupt(); assertTrue(first.get(3, TimeUnit.SECONDS));
                var secondThread = new AtomicReference<Thread>();
                var second = executor.submit(() -> { secondThread.set(Thread.currentThread()); return flights.share(key, () -> { fail("Permit leaked"); return null; }); });
                waiting(secondThread, second); release.countDown();
                assertSame(result, second.get(3, TimeUnit.SECONDS)); assertSame(result, owner.get(3, TimeUnit.SECONDS));
            } finally { release.countDown(); }
        }
    }
}
