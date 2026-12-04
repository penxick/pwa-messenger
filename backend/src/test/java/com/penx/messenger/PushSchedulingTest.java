package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.repository.ChatMemberRepository;
import com.penx.messenger.repository.PushSubscriptionRepository;
import com.penx.messenger.service.PushNotificationService;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Executors;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PushSchedulingTest {
    @Test
    void recipientLookupRunsOutsideCaller() throws Exception {
        var members = mock(ChatMemberRepository.class);
        var subscriptions = mock(PushSubscriptionRepository.class);
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var delivered = new CountDownLatch(1);
        when(members.findPushRecipientIds(10L, 1L)).thenAnswer(invocation -> {
            entered.countDown();
            if (!release.await(5, TimeUnit.SECONDS)) throw new AssertionError("Lookup was never released");
            return List.of(3L);
        });
        when(subscriptions.findByUserId(3L)).thenAnswer(invocation -> {
            delivered.countDown();
            return List.of();
        });
        var service = new PushNotificationService(subscriptions, members, new ObjectMapper(), "synthetic", "synthetic", "mailto:test@example.invalid");
        try (var caller = Executors.newSingleThreadExecutor()) {
            var returned = caller.submit(() -> service.notifyChat(10L, 1L, "Synthetic", "Synthetic"));
            try {
                assertTrue(entered.await(5, TimeUnit.SECONDS));
                returned.get(2, TimeUnit.SECONDS);
            } finally {
                release.countDown();
            }
            assertTrue(delivered.await(5, TimeUnit.SECONDS));
            verify(subscriptions, times(1)).findByUserId(3L);
            verify(subscriptions, never()).findByUserId(1L);
            verify(subscriptions, never()).findByUserId(2L);
        } finally {
            org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "stopDelivery");
        }
    }

    @Test
    void pendingTestRequestsAreCoalescedAndQueueHasABound() throws Exception {
        var members = mock(ChatMemberRepository.class);
        var subscriptions = mock(PushSubscriptionRepository.class);
        var started = new CountDownLatch(4);
        var release = new CountDownLatch(1);
        when(subscriptions.findByUserId(anyLong())).thenAnswer(call -> {
            started.countDown();
            release.await(10, TimeUnit.SECONDS);
            return List.of();
        });
        var service = new PushNotificationService(subscriptions, members, new ObjectMapper(), "synthetic", "synthetic", "mailto:test@example.invalid");
        try {
            for (long user = 1; user <= 4; user++) service.sendTest(user);
            assertTrue(started.await(5, TimeUnit.SECONDS));
            for (int repeat = 0; repeat < 200; repeat++) service.sendTest(1);
            for (long user = 5; user <= 132; user++) service.sendTest(user);
            assertThrows(com.penx.messenger.exception.PushCapacityException.class, () -> service.sendTest(133));
            assertThrows(com.penx.messenger.exception.PushCapacityException.class, () -> service.sendTest(133));
            verify(subscriptions, times(1)).findByUserId(1L);
        } finally {
            release.countDown();
            org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "stopDelivery");
        }
    }

    @Test
    void unconfiguredPushDoesNotLookUpMembersOrSubscriptions() {
        var members = mock(ChatMemberRepository.class);
        var subscriptions = mock(PushSubscriptionRepository.class);
        var service = new PushNotificationService(subscriptions, members, new ObjectMapper(), "", "", "mailto:test@example.invalid");
        service.notifyChat(10L, 1L, "Synthetic", "Synthetic");
        service.sendTest(1L);
        verifyNoInteractions(members, subscriptions);
    }

}
