package com.penx.messenger;

import com.penx.messenger.entity.User;
import com.penx.messenger.repository.PushSubscriptionRepository;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.PushNotificationService;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.*;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"push.vapid-public-key=synthetic-public", "push.vapid-private-key=synthetic-private"})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test") @Transactional
class PushApiRegressionTest {
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired PushSubscriptionRepository subscriptions;
    @Autowired TokenService tokens;
    @Autowired jakarta.persistence.EntityManager em;
    @MockitoSpyBean PushNotificationService push;
    @BeforeEach void suppressExternalDelivery() { doNothing().when(push).sendTest(anyLong()); }

    @Test void everyPushRouteRequiresValidBearer() throws Exception {
        for (String path : java.util.List.of("public-key", "status", "subscribe", "unsubscribe", "test")) {
            for (String bearer : java.util.List.of("", "Bearer malformed")) {
                var request = (path.equals("public-key") || path.equals("status"))
                    ? get("/api/push/" + path) : post("/api/push/" + path).contentType("application/json").content("{}");
                if (!bearer.isEmpty()) request.header("Authorization", bearer);
                mvc.perform(request).andExpect(status().isUnauthorized());
            }
        }
        verify(push, never()).sendTest(anyLong());
    }

    @Test void invalidSubscriptionsReturn400WithoutChangingStoredSubscription() throws Exception {
        var user = user("push_api_invalid"); String bearer = "Bearer " + tokens.create(user);
        String endpoint = "https://push.test.invalid/preserved";
        var json = new com.fasterxml.jackson.databind.ObjectMapper();
        var valid = java.util.Map.of("endpoint", endpoint, "keys", java.util.Map.of("p256dh", "synthetic-key", "auth", "synthetic-auth"));
        subscribe(bearer, json.writeValueAsString(valid));
        var bodies = new java.util.ArrayList<String>();
        bodies.add("{}");
        for (String invalidEndpoint : java.util.List.of("https://localhost/push",
                "https://127.0.0.1/push", "https://push.test.invalid:8443/push",
                "https://credential@push.test.invalid/push", "https://push.test.invalid/push#fragment")) {
            bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", invalidEndpoint, "keys", valid.get("keys"))));
        }
        bodies.add("{\"keys\":{\"p256dh\":\"key\",\"auth\":\"auth\"}}");
        bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", endpoint, "keys", java.util.Map.of("auth", "auth"))));
        bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", endpoint, "keys", java.util.Map.of("p256dh", "key"))));
        bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", "http://push.test.invalid/x", "keys", valid.get("keys"))));
        bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", "https://push.test.invalid/" + "x".repeat(2048), "keys", valid.get("keys"))));
        bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", endpoint, "keys", java.util.Map.of("p256dh", "x".repeat(513), "auth", "auth"))));
        bodies.add(json.writeValueAsString(java.util.Map.of("endpoint", endpoint, "keys", java.util.Map.of("p256dh", "key", "auth", "x".repeat(257)))));
        for (String body : bodies) {
            mvc.perform(post("/api/push/subscribe").header("Authorization", bearer).contentType("application/json").content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("status").value(400));
        }
        em.flush(); em.clear();
        var stored = subscriptions.findByEndpoint(endpoint).orElseThrow();
        assertEquals("synthetic-key", stored.p256dh); assertEquals("synthetic-auth", stored.auth);
        assertEquals(user.getId(), stored.userId); counts(bearer, 1);
        verify(push, never()).sendTest(anyLong());
    }

    @Test void subscriptionTransferAndUnsubscribeRespectCurrentAccount() throws Exception {
        var a = user("push_api_a"); var b = user("push_api_b");
        String authA = "Bearer " + tokens.create(a), authB = "Bearer " + tokens.create(b);
        String endpoint = "https://push.test.invalid/synthetic-endpoint";
        String body = "{\"endpoint\":\"" + endpoint + "\",\"keys\":{\"p256dh\":\"synthetic-key\",\"auth\":\"synthetic-auth\"}}";
        subscribe(authA, body); subscribe(authA, body);
        counts(authA, 1); counts(authB, 0);
        em.flush(); em.clear();
        assertEquals(a.getId().longValue(), subscriptions.findByEndpoint(endpoint).orElseThrow().userId);
        unsubscribe(authB, endpoint); counts(authA, 1);
        subscribe(authB, body); counts(authA, 0); counts(authB, 1);
        em.flush(); em.clear();
        assertEquals(b.getId().longValue(), subscriptions.findByEndpoint(endpoint).orElseThrow().userId);
        unsubscribe(authA, endpoint); counts(authB, 1);
        unsubscribe(authB, endpoint); unsubscribe(authB, endpoint);
        counts(authA, 0); counts(authB, 0);
        em.flush(); em.clear();
        assertTrue(subscriptions.findByEndpoint(endpoint).isEmpty());
        verify(push, never()).sendTest(anyLong());
    }

    @Test void subscriptionCapAllowsRefreshAndOwnershipTransfer() throws Exception {
        var a = user("push_cap_a");
        var b = user("push_cap_b");
        String authA = "Bearer " + tokens.create(a);
        String authB = "Bearer " + tokens.create(b);
        String body = "{\"endpoint\":\"https://push.test.invalid/cap-%d\",\"keys\":{\"p256dh\":\"synthetic\",\"auth\":\"synthetic\"}}";
        for (int slot = 0; slot < 12; slot++) subscribe(authA, body.formatted(slot));
        subscribe(authA, body.formatted(0));
        counts(authA, 12);

        subscribe(authB, body.formatted(0));
        counts(authA, 11);
        counts(authB, 1);
        subscribe(authA, body.formatted(12));
        mvc.perform(post("/api/push/subscribe").header("Authorization", authA).contentType("application/json")
            .content(body.formatted(0))).andExpect(status().isBadRequest());
        counts(authA, 12);
        counts(authB, 1);
    }

    @Test void keyStatusAndTestRouteSeparateConfigurationFromDelivery() throws Exception {
        var user = user("push_api_status"); String bearer = "Bearer " + tokens.create(user);
        mvc.perform(get("/api/push/public-key").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("publicKey").value("synthetic-public"));
        counts(bearer, 0);
        mvc.perform(post("/api/push/test").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("queued").value(true));
        verify(push).sendTest(user.getId());
        doReturn(false).when(push).configured();
        mvc.perform(get("/api/push/public-key").header("Authorization", bearer))
            .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("message").value("Web Push не настроен"));
        mvc.perform(get("/api/push/status").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("configured").value(false))
            .andExpect(jsonPath("subscriptions").value(0));
    }
    private User user(String name) {
        var user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("synthetic"); return users.saveAndFlush(user);
    }
    private void subscribe(String bearer, String body) throws Exception {
        mvc.perform(post("/api/push/subscribe").header("Authorization", bearer).contentType("application/json").content(body))
            .andExpect(status().isOk()).andExpect(jsonPath("ok").value(true));
    }
    private void unsubscribe(String bearer, String endpoint) throws Exception {
        mvc.perform(post("/api/push/unsubscribe").header("Authorization", bearer).contentType("application/json")
            .content("{\"endpoint\":\"" + endpoint + "\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("ok").value(true));
    }
    private void counts(String bearer, int count) throws Exception {
        mvc.perform(get("/api/push/status").header("Authorization", bearer)).andExpect(status().isOk())
            .andExpect(jsonPath("configured").value(true)).andExpect(jsonPath("subscriptions").value(count));
    }
}
