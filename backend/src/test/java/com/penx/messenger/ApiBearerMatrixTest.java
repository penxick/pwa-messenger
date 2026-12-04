package com.penx.messenger;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.*;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest @ActiveProfiles("test")
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
class ApiBearerMatrixTest {
    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired JwtDecoder decoder;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;
    static final Set<String> PUBLIC = Set.of("POST /api/users/register", "POST /api/users/login",
        "POST /api/email/verify", "POST /api/email/resend");
    static final Set<String> ALL = Set.of(
        "POST /api/users/register", "POST /api/users/login", "GET /api/users/public/{publicId}",
        "GET /api/users/search", "GET /api/users/me/privacy", "PUT /api/users/me/privacy/{field}", "PATCH /api/users/{id}/public-id", "PATCH /api/users/{id}/password",
        "GET /api/users/{id}/profile", "GET /api/users/{id}/avatar", "GET /api/users/{id}/public-profile",
        "PATCH /api/users/{id}/profile", "POST /api/email/send-code/{userId}", "POST /api/email/resend",
        "POST /api/email/verify", "POST /api/chats/private/open", "POST /api/chats/messages",
        "POST /api/chats/{chatId}/attachments", "GET /api/chats/files/{storedName}",
        "GET /api/chats/{chatId}/messages", "GET /api/chats/{chatId}/messages/page",
        "PATCH /api/chats/{chatId}/messages/{id}", "POST /api/chats/{chatId}/messages/delete",
        "PUT /api/chats/{chatId}/pinned-message", "POST /api/chats/{chatId}/messages/forward",
        "GET /api/chats/{chatId}/messages/around",
        "GET /api/chats/{chatId}/media-views", "PUT /api/chats/{chatId}/messages/{messageId}/media-view",
        "POST /api/chats/{chatId}/read/{messageId}", "PUT /api/chats/{chatId}/pin", "PUT /api/chats/{chatId}/mute",
        "DELETE /api/chats/{chatId}", "GET /api/chats/{chatId}", "GET /api/chats/user/{userId}",
        "POST /api/presence/heartbeat", "GET /api/presence/{userId}", "GET /api/presence/batch",
        "GET /api/push/public-key", "POST /api/push/subscribe", "POST /api/push/unsubscribe",
        "GET /api/push/status", "POST /api/push/test", "GET /api/test");

    @Test void allApplicationRoutesMatchAcceptanceManifestAndRejectInvalidBearer() throws Exception {
        Set<String> actual = new TreeSet<>();
        mappings.getHandlerMethods().forEach((mapping, handler) -> {
            for (String path : mapping.getPatternValues()) {
                if (path.startsWith("/api/")) for (var method : mapping.getMethodsCondition().getMethods())
                    actual.add(method.name() + " " + path);
            }
        });
        assertEquals(43, ALL.size()); assertEquals(ALL, actual);
        String expired = expiredToken();
        assertThrows(JwtValidationException.class, () -> decoder.decode(expired));
        int protectedRoutes = 0;
        for (String route : ALL) {
            if (PUBLIC.contains(route)) continue;
            protectedRoutes++;
            for (String bearer : List.of("", "Bearer malformed", "Bearer " + expired))
                perform(route, bearer, 401);
        }
        assertEquals(39, protectedRoutes);
    }

    @Test void publicRoutesAllowAnonymousParsingButRejectSuppliedInvalidBearer() throws Exception {
        String expired = expiredToken();
        for (String route : PUBLIC) {
            perform(route, "", 400);
            perform(route, "Bearer malformed", 401);
            perform(route, "Bearer " + expired, 401);
        }
    }

    private void perform(String route, String bearer, int expected) throws Exception {
        String[] parts = route.split(" ", 2);
        // Concrete synthetic path: JWT rejection precedes parameter/body binding.
        String path = parts[1].replaceAll("\\{[^}]+}", "777777");
        var req = request(org.springframework.http.HttpMethod.valueOf(parts[0]), path)
            .contentType("application/json").content("{");
        if (!bearer.isEmpty()) req.header("Authorization", bearer);
        // Failures identify only method/path/status, never bearer/header values.
        mvc.perform(req).andExpect(result -> assertEquals(expected, result.getResponse().getStatus(), route));
    }

    private String expiredToken() {
        Instant now = Instant.now();
        var claims = JwtClaimsSet.builder().issuer("penx-messenger").subject("777777")
            .issuedAt(now.minusSeconds(7200)).expiresAt(now.minusSeconds(3600)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
