package com.penx.messenger.service;

import java.util.HashMap;
import java.util.Map;

/** Per-process, per-account token bucket: six messages immediately, then one every two seconds. */
public final class MessageRateLimiter {
    private static final double CAPACITY = 6;
    private static final long REFILL_NANOS = 2_000_000_000L;
    private final Map<Long, Bucket> buckets = new HashMap<>();
    private record Bucket(double tokens, long time) {}

    public synchronized void acquire(long userId) {
        long now = System.nanoTime();
        if (buckets.size() >= 4096) {
            buckets.entrySet().removeIf(e -> now - e.getValue().time() >= 60_000_000_000L);
            if (buckets.size() >= 4096 && !buckets.containsKey(userId)) {
                throw new RateLimitException(2);
            }
        }
        Bucket previous = buckets.getOrDefault(userId, new Bucket(CAPACITY, now));
        double tokens = Math.min(CAPACITY, previous.tokens() + Math.max(0, now - previous.time()) / (double) REFILL_NANOS);
        if (tokens < 1) {
            buckets.put(userId, new Bucket(tokens, now));
            throw new RateLimitException(Math.max(1, (long) Math.ceil((1 - tokens) * 2)));
        }
        buckets.put(userId, new Bucket(tokens - 1, now));
    }

    public static final class RateLimitException extends RuntimeException {
        private final long retryAfter;
        public RateLimitException(long retryAfter) { this.retryAfter = retryAfter; }
        public long retryAfter() { return retryAfter; }
    }
}
