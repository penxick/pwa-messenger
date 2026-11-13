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
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;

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

    @Test void compareFullPageAndIdleDeltaOnSameSyntheticHistory() throws Exception {
        var a = user("payloada"); var b = user("payloadb");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        var rows = new ArrayList<Object[]>();
        for (int i = 0; i < 1000; i++) rows.add(new Object[]{chat, a.getId(), "fixture-" + i + " " + "x".repeat(500)});
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(status ->
            jdbc.batchUpdate("insert into messages(chat_id,sender_id,type,text,created_at) values (?,?,'TEXT',?,CURRENT_TIMESTAMP)", rows));
        long newest = jdbc.queryForObject("select max(id) from messages where chat_id=?", Long.class, chat);
        String root = "/api/chats/" + chat + "/messages", token = tokens.create(b);
        var paths = Map.of("full", root, "page", root + "/page", "idleDelta", root + "/page?after=" + newest);
        var samples = new LinkedHashMap<String, List<Double>>();
        var sizes = new LinkedHashMap<String, Integer>();
        paths.keySet().forEach(key -> samples.put(key, new ArrayList<>()));
        try (var client = HttpClient.newHttpClient()) {
            for (int round = 0; round < 32; round++) {
                var order = new ArrayList<>(List.of("full", "page", "idleDelta"));
                Collections.rotate(order, round % 3);
                for (String mode : order) {
                    long start = System.nanoTime();
                    var response = request(client, token, paths.get(mode), null);
                    double ms = (System.nanoTime() - start) / 1_000_000.0;
                    var payload = json.readTree(response.body());
                    var items = mode.equals("full") ? payload : payload.path("items");
                    assertEquals(mode.equals("full") ? 1000 : mode.equals("page") ? 50 : 0, items.size());
                    if (!mode.equals("idleDelta")) assertEquals(newest, items.get(items.size() - 1).path("id").asLong());
                    if (round >= 2) samples.get(mode).add(ms);
                    sizes.put(mode, response.body().getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
                }
            }
        }
        assertTrue(sizes.get("page") < sizes.get("full"));
        assertTrue(sizes.get("idleDelta") < sizes.get("page"));
        var report = new LinkedHashMap<String, Object>();
        report.put("scope", "Same current backend, 1000 synthetic text messages, alternating request order, 2 warmups + 30 samples per mode, uncompressed UTF-8 HTTP response; not historical baseline");
        try (var connection = datasource.getConnection()) { report.put("database", connection.getMetaData().getDatabaseProductName()); }
        report.put("responseBytes", sizes);
        report.put("milliseconds", samples);
        var percentiles = new LinkedHashMap<String, Object>();
        samples.forEach((mode, values) -> {
            var sorted = values.stream().sorted().toList();
            percentiles.put(mode, Map.of("p50Ms", sorted.get(14), "p95Ms", sorted.get(28)));
        });
        report.put("percentiles", percentiles);
        json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target", "history-http-comparison.json").toFile(), report);
    }
}
