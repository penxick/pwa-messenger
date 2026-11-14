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
