package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "server.address=127.0.0.1")
@ActiveProfiles("test")
class TwoClientHttpTest {
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    @Autowired ObjectMapper json;
    @Autowired javax.sql.DataSource datasource;

    private User user(String prefix) {
        String name = prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        var user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }

    private HttpResponse<String> request(HttpClient client, String token, String path, String body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .timeout(Duration.ofSeconds(10)).header("Authorization", "Bearer " + token);
        if (body != null) request.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
        var response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), path);
        return response;
    }

    @Test void committedMessagesReachSecondAuthenticatedHttpClientAndReadBack() throws Exception {
        var a = user("httpa"); var b = user("httpb");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        String tokenA = tokens.create(a), tokenB = tokens.create(b);
        var elapsed = new ArrayList<Double>();
        var responseBytes = new ArrayList<Integer>();
        long cursor = 0;
        try (var sender = HttpClient.newHttpClient(); var receiver = HttpClient.newHttpClient()) {
            for (int i = 0; i < 32; i++) {
                String text = "HTTP fixture " + i + " " + "x".repeat(500);
                long start = System.nanoTime();
                var sent = json.readTree(request(sender, tokenA, "/api/chats/messages",
                    json.writeValueAsString(Map.of("chatId", chat, "senderId", a.getId(), "text", text))).body());
                long id = sent.path("id").asLong();
                assertTrue(id > cursor);
                var response = request(receiver, tokenB, "/api/chats/" + chat + "/messages/page?after=" + cursor, null);
                var page = json.readTree(response.body());
                assertEquals(1, page.path("items").size());
                assertEquals(id, page.path("items").get(0).path("id").asLong());
                assertEquals(text, page.path("items").get(0).path("text").asText());
                if (i >= 2) {
                    elapsed.add((System.nanoTime() - start) / 1_000_000.0);
                    responseBytes.add(response.body().getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
                }
                cursor = id;
            }
            request(receiver, tokenB, "/api/chats/" + chat + "/read/" + cursor, "{}");
            var confirmation = json.readTree(request(sender, tokenA, "/api/chats/" + chat + "/messages/page", null).body());
            assertEquals(cursor, confirmation.path("recipientReadThrough").asLong());
        }
        var sorted = elapsed.stream().sorted().toList();
        var report = new LinkedHashMap<String, Object>();
        report.put("scope", "Synthetic localhost send response + immediate second-client GET; 2 warmups, 30 samples; excludes polling wait, browser rendering and Push");
        try (var connection = datasource.getConnection()) {
            report.put("database", connection.getMetaData().getDatabaseProductName());
        }
        report.put("milliseconds", elapsed);
        report.put("p50Ms", sorted.get(14)); report.put("p95Ms", sorted.get(28));
        report.put("historyResponseBytes", responseBytes);
        json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target", "two-client-http.json").toFile(), report);
    }
}
