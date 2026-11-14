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
        var sendAck = new ArrayList<Double>();
        var receiveGet = new ArrayList<Double>();
        var responseBytes = new ArrayList<Integer>();
        long cursor = 0;
        try (var sender = HttpClient.newHttpClient(); var receiver = HttpClient.newHttpClient()) {
            for (int i = 0; i < 32; i++) {
                String text = "HTTP fixture " + i + " " + "x".repeat(500);
                long start = System.nanoTime();
                var sentResponse = request(sender, tokenA, "/api/chats/messages",
                    json.writeValueAsString(Map.of("chatId", chat, "senderId", a.getId(), "text", text)));
                long acknowledged = System.nanoTime();
                var sent = json.readTree(sentResponse.body());
                long id = sent.path("id").asLong();
                assertTrue(id > cursor);
                long getStart = System.nanoTime();
                var response = request(receiver, tokenB, "/api/chats/" + chat + "/messages/page?after=" + cursor, null);
                long getEnd = System.nanoTime();
                var page = json.readTree(response.body());
                assertEquals(1, page.path("items").size());
                assertEquals(id, page.path("items").get(0).path("id").asLong());
                assertEquals(text, page.path("items").get(0).path("text").asText());
                if (i >= 2) {
                    elapsed.add((System.nanoTime() - start) / 1_000_000.0);
                    sendAck.add((acknowledged-start)/1_000_000.0);
                    receiveGet.add((getEnd-getStart)/1_000_000.0);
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
        report.put("sendAckMilliseconds",sendAck);
        report.put("receiverGetMilliseconds",receiveGet);
        report.put("sendAckPercentiles",percentiles(sendAck));
        report.put("receiverGetPercentiles",percentiles(receiveGet));
        report.put("splitScope","sendAck includes request JSON preparation and complete POST body; receiverGet is subsequent complete GET body; aggregate also includes parsing/assertions; no polling/browser paint");
        provenance(report);
        json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target", "two-client-http.json").toFile(), report);
    }

    private Map<String,Double> percentiles(List<Double> values) {
        assertEquals(30,values.size());
        var sorted=values.stream().sorted().toList();
        return Map.of("p50Ms",sorted.get(14),"p95Ms",sorted.get(28));
    }

    private void provenance(Map<String,Object> report) throws Exception {
        report.put("measuredAtUtc",java.time.Instant.now().toString());
        report.put("javaVersion",System.getProperty("java.runtime.version"));
        try(var connection=datasource.getConnection()){report.put("databaseVersion",connection.getMetaData().getDatabaseProductVersion());}
        byte[] source=java.nio.file.Files.readAllBytes(java.nio.file.Path.of("src/test/java/com/penx/messenger/TwoClientHttpTest.java"));
        report.put("testSourceSha256",java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(source)));
    }

    @Test void compareLegacyAndCompactChatListOnSameFixtures() throws Exception {
        var owner=user("listowner");var peers=new ArrayList<User>();var ids=new ArrayList<Long>();
        byte[] avatar=new byte[32*1024];
        byte[] png=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=");
        System.arraycopy(png,0,avatar,0,png.length);
        String dataUrl="data:image/png;base64,"+Base64.getEncoder().encodeToString(avatar);
        var samples=new LinkedHashMap<String,List<Double>>();samples.put("legacy",new ArrayList<>());samples.put("compact",new ArrayList<>());
        var sizes=new LinkedHashMap<String,Integer>();
        try {
            for(int i=0;i<12;i++) {
                var peer=user("listpeer");peers.add(peer);peer.setAvatarUrl(dataUrl);users.saveAndFlush(peer);
                long chat=chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(),peer.getPublicId())).getId();ids.add(chat);
                chats.sendMessage(new com.penx.messenger.dto.SendMessageRequest(chat,peer.getId(),"List fixture "+i));
                if(i<3) chats.setPinned(chat,owner.getId(),true);
            }
            String token=tokens.create(owner),path="/api/chats/user/"+owner.getId();
            com.fasterxml.jackson.databind.JsonNode canonical=null;
            try(var client=HttpClient.newHttpClient()) {
                for(int round=0;round<32;round++) {
                    for(String mode:round%2==0?List.of("legacy","compact"):List.of("compact","legacy")) {
                        long start=System.nanoTime();
                        var response=request(client,token,path+"?compact="+mode.equals("compact"),null);
                        double ms=(System.nanoTime()-start)/1_000_000.0;
                        var payload=json.readTree(response.body());assertEquals(12,payload.size());
                        assertEquals(3,java.util.stream.StreamSupport.stream(payload.spliterator(),false).filter(row->row.path("pinned").asBoolean()).count());
                        for(var row:payload) {
                            var other=row.path("otherUser");String value=other.path("avatarUrl").asText();
                            if(mode.equals("legacy")) assertTrue(dataUrl.equals(value),"Legacy avatar bytes preserved");
                            else assertTrue(value.startsWith("/api/users/"+other.path("id").asLong()+"/avatar"),"Compact protected avatar URL");
                            ((com.fasterxml.jackson.databind.node.ObjectNode)other).put("avatarUrl","");
                        }
                        if(canonical==null) canonical=payload;else assertEquals(canonical,payload,"Equivalent chat order and fields except avatar representation");
                        if(round>=2) samples.get(mode).add(ms);
                        sizes.put(mode,response.body().getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
                    }
                }
            }
            assertTrue(sizes.get("compact")<sizes.get("legacy"));
            var report=new LinkedHashMap<String,Object>();
            report.put("scope","Same current backend,12synthetic chats/3pins,12avatars32KiB padded1x1PNG,2warmups+30alternating pairs; complete uncompressed UTF-8 HTTP body; excludes avatar GETs/browser/polling; not historical baseline");
            try(var connection=datasource.getConnection()){report.put("database",connection.getMetaData().getDatabaseProductName());}
            report.put("milliseconds",samples);report.put("responseBytes",sizes);
            report.put("percentiles",Map.of("legacy",percentiles(samples.get("legacy")),"compact",percentiles(samples.get("compact"))));
            provenance(report);
            json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target/chat-list-http-comparison.json").toFile(),report);
        } finally {
            for(long id:ids) chats.deleteChat(id,owner.getId(),true);
            for(var peer:peers) users.deleteById(peer.getId());users.deleteById(owner.getId());
        }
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
        provenance(report);
        json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target", "history-http-comparison.json").toFile(), report);
    }
}
