package com.penx.messenger.service;

import java.util.concurrent.*;
import java.util.function.Supplier;

/** Shares only currently executing work; completed representations are never cached. */
final class PreviewFlights {
    record Key(String storedName, String contentType, Long size) {}
    private final ConcurrentHashMap<Key, CompletableFuture<AvatarPreview.Result>> active = new ConcurrentHashMap<>();
    private final Semaphore waiters;
    private final long waitMillis;

    PreviewFlights(int maxWaiters, long waitMillis) {
        if (maxWaiters < 1 || waitMillis < 1) throw new IllegalArgumentException("Invalid preview follower budget");
        this.waiters = new Semaphore(maxWaiters);
        this.waitMillis = waitMillis;
    }

    AvatarPreview.Result share(Key key, Supplier<AvatarPreview.Result> compute) {
        var created = new CompletableFuture<AvatarPreview.Result>();
        var existing = active.putIfAbsent(key, created);
        if (existing == null) {
            try {
                var value = compute.get();
                created.complete(value);
                return value;
            } catch (RuntimeException | Error failure) {
                created.completeExceptionally(failure);
                throw failure;
            } finally { active.remove(key, created); }
        }
        if (!waiters.tryAcquire()) return null;
        try {
            return existing.get(waitMillis, TimeUnit.MILLISECONDS);
        } catch (TimeoutException timeout) {
            return null;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return null;
        } catch (ExecutionException failure) {
            if (failure.getCause() instanceof RuntimeException runtime) throw runtime;
            if (failure.getCause() instanceof Error error) throw error;
            throw new IllegalStateException("Preview computation failed", failure.getCause());
        } finally { waiters.release(); }
    }
}
