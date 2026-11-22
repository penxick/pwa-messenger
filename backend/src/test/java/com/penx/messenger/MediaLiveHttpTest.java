package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@ActiveProfiles("test")
class MediaLiveHttpTest {
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    @Autowired ObjectMapper json;

    private User user() {
        String name = "media" + UUID.randomUUID().toString().replace("-", "");
        User value = new User();
        value.setUsername(name); value.setPublicId(name); value.setEmail(name + "@test.invalid"); value.setPassword("synthetic");
        return users.saveAndFlush(value);
    }

    private HttpResponse<byte[]> send(HttpClient client, String token, String path, String method, byte[] body, String type) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
        if (token != null) builder.header("Authorization", "Bearer " + token);
        if (type != null) builder.header("Content-Type", type);
        builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body));
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private byte[] multipart(String boundary, long sender, String name, String mime, byte[] file, byte[] poster) throws Exception {
        var out = new ByteArrayOutputStream();
        out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"senderId\"\r\n\r\n" + sender + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + name + "\"\r\nContent-Type: " + mime + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(file); out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        if (poster != null) {
            out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"poster\"; filename=\"poster.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(poster); out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return out.toByteArray();
    }

    private String account(User user) throws Exception {
        return json.writeValueAsString(java.util.Map.of("user", java.util.Map.of("id", user.getId(),
            "username", user.getUsername(), "publicId", user.getPublicId()), "token", tokens.create(user)));
    }

    @Test
    @EnabledIfSystemProperty(named = "penx.media.browser", matches = "true")
    void twoRealBrowserSessionsSynchronizePlaybackOnPostgres() throws Exception {
        User a = user(), b = user();
        String syntheticPassword = "MediaFixture123";
        b.setPassword(new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder().encode(syntheticPassword));
        b.setEmailVerified(true);
        users.saveAndFlush(b);
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        Process child = null;
        try {
            assertTrue(java.nio.file.Files.exists(java.nio.file.Path.of("../frontend/dist/index.html")), "Build frontend first");
            var builder = new ProcessBuilder("node", "src/test/browser/media-status.mjs");
            builder.environment().put("PENX_UI_URL", "http://127.0.0.1:" + port);
            builder.environment().put("PENX_UI_A_JSON", account(a));
            builder.environment().put("PENX_UI_B_JSON", account(b));
            builder.environment().put("PENX_UI_B_PASSWORD", syntheticPassword);
            builder.environment().put("PENX_UI_CHAT_ID", Long.toString(chat));
            var log = java.nio.file.Path.of("target/media-browser.log");
            child = builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(150, java.util.concurrent.TimeUnit.SECONDS), "Media browser test timed out");
            assertEquals(0, child.exitValue(), "Media browser test failed; see target/media-browser.log");
            assertTrue(java.nio.file.Files.readString(log).contains("MEDIA_BROWSER_OK"));
        } finally {
            if (child != null && child.isAlive()) {
                child.descendants().forEach(ProcessHandle::destroyForcibly);
                child.destroyForcibly();
            }
            chats.deleteChat(chat, a.getId(), true);
            users.deleteById(a.getId()); users.deleteById(b.getId());
        }
    }

    @Test void twoRecipientsHaveProtectedPosterAndPersistentIndependentPlaybackStatuses() throws Exception {
        User a = user(), b = user(), outsider = user();
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        String tokenA = tokens.create(a), tokenB = tokens.create(b), tokenOutsider = tokens.create(outsider);
        var image = new BufferedImage(32, 32, BufferedImage.TYPE_INT_RGB);
        var jpeg = new ByteArrayOutputStream(); ImageIO.write(image, "jpeg", jpeg);
        byte[] video = {0x1a, 0x45, (byte) 0xdf, (byte) 0xa3, 1, 2, 3};
        byte[] voice = {1, 2, 3, 4};
        try (var client = HttpClient.newHttpClient()) {
            String uploadPath = "/api/chats/" + chat + "/attachments";
            String boundary = "penx-fixture-boundary";
            var sentVideo = send(client, tokenA, uploadPath, "POST", multipart(boundary, a.getId(), "round-video.webm", "video/webm;codecs=vp8,opus", video, jpeg.toByteArray()), "multipart/form-data; boundary=" + boundary);
            assertEquals(200, sentVideo.statusCode());
            var videoMessage = json.readTree(sentVideo.body());
            long videoId = videoMessage.path("id").asLong();
            var attachment = videoMessage.path("attachments").get(0);
            String poster = attachment.path("posterUrl").asText();
            String original = attachment.path("url").asText();
            assertFalse(poster.isBlank());
            assertEquals(401, send(client, null, poster, "GET", null, null).statusCode());
            assertEquals(403, send(client, tokenOutsider, poster, "GET", null, null).statusCode());
            var receivedPoster = send(client, tokenB, poster, "GET", null, null);
            assertEquals(200, receivedPoster.statusCode()); assertArrayEquals(jpeg.toByteArray(), receivedPoster.body());
            var receivedVideo = send(client, tokenB, original, "GET", null, null);
            assertEquals(200, receivedVideo.statusCode()); assertArrayEquals(video, receivedVideo.body());
            String page = "/api/chats/" + chat + "/messages/page";
            assertFalse(json.readTree(send(client, tokenB, page, "GET", null, null).body()).path("items").get(0).path("mediaViewed").asBoolean());
            String mark = "/api/chats/" + chat + "/messages/" + videoId + "/media-view";
            assertEquals(403, send(client, tokenA, mark, "PUT", null, null).statusCode());
            assertEquals(403, send(client, tokenOutsider, mark, "PUT", null, null).statusCode());
            assertEquals(200, send(client, tokenB, mark, "PUT", null, null).statusCode());
            assertEquals(200, send(client, tokenB, mark, "PUT", null, null).statusCode());
            assertTrue(json.readTree(send(client, tokenA, page, "GET", null, null).body()).path("items").get(0).path("mediaViewedByRecipient").asBoolean());
            String batch = "/api/chats/" + chat + "/media-views?ids=" + videoId;
            assertTrue(json.readTree(send(client, tokenB, batch, "GET", null, null).body()).path(Long.toString(videoId)).path("mediaViewed").asBoolean());
            var sentVoice = send(client, tokenA, uploadPath, "POST", multipart(boundary, a.getId(), "voice-message.webm", "audio/webm", voice, null), "multipart/form-data; boundary=" + boundary);
            assertEquals(200, sentVoice.statusCode());
            var voiceMessage = json.readTree(sentVoice.body());
            long voiceId = voiceMessage.path("id").asLong();
            assertEquals(200, send(client, tokenB, voiceMessage.path("attachments").get(0).path("url").asText(), "GET", null, null).statusCode());
            String voiceBatch = "/api/chats/" + chat + "/media-views?ids=" + voiceId;
            assertFalse(json.readTree(send(client, tokenB, voiceBatch, "GET", null, null).body()).path(Long.toString(voiceId)).path("mediaViewed").asBoolean());
            assertEquals(200, send(client, tokenB, "/api/chats/" + chat + "/messages/" + voiceId + "/media-view", "PUT", null, null).statusCode());
            assertTrue(json.readTree(send(client, tokenB, voiceBatch, "GET", null, null).body()).path(Long.toString(voiceId)).path("mediaViewed").asBoolean());
        } finally {
            chats.deleteChat(chat, a.getId(), true);
            users.deleteById(a.getId()); users.deleteById(b.getId()); users.deleteById(outsider.getId());
        }
    }
}
