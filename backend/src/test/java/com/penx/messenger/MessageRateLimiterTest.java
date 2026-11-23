package com.penx.messenger;

import com.penx.messenger.exception.GlobalExceptionHandler;
import com.penx.messenger.service.MessageRateLimiter;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class MessageRateLimiterTest {
    @Test void limitsBurstPerAccountAndSuppliesRetryAfter() {
        var limiter = new MessageRateLimiter();
        for (int i = 0; i < 6; i++) limiter.acquire(1);
        var error = assertThrows(MessageRateLimiter.RateLimitException.class, () -> limiter.acquire(1));
        assertDoesNotThrow(() -> limiter.acquire(2));
        var response = new GlobalExceptionHandler().handleRateLimit(error);
        assertEquals(429, response.getStatusCode().value());
        assertTrue(Long.parseLong(response.getHeaders().getFirst("Retry-After")) >= 1);
    }
}
