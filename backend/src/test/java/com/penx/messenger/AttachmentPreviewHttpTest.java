package com.penx.messenger;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.AttachmentRepository;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Random;
import java.util.UUID;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.CRC32;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc(print = org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint.NONE)
@ActiveProfiles("test") @Transactional
class AttachmentPreviewHttpTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired AttachmentRepository attachments;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    private final List<Path> createdFiles = new ArrayList<>();

    @Test void deniedRequestsDoNotJoinAnAlreadyRunningPreview() throws Exception {
        var fixture = conversation();
        byte[] original = image(900, 600, "png");
        var uploaded = upload(fixture, "shared.png", "image/png", original);
        var started = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        try (var executor = java.util.concurrent.Executors.newSingleThreadExecutor()) {
            var owner = executor.submit(() -> com.penx.messenger.service.AttachmentPreview.create(
                uploaded.path("storedName").asText(), (long) original.length, () -> {
                    started.countDown();
                    try { assertTrue(release.await(10, java.util.concurrent.TimeUnit.SECONDS)); }
                    catch (InterruptedException e) { throw new RuntimeException(e); }
                    return new org.springframework.core.io.ByteArrayResource(original);
                }, "image/png"));
            try {
                assertTrue(started.await(3, java.util.concurrent.TimeUnit.SECONDS));
                String path = uploaded.path("url").asText();
                mvc.perform(get(path).param("preview", "true")).andExpect(status().isUnauthorized());
                mvc.perform(get(path).param("preview", "true").header("Authorization", bearer(user())))
                    .andExpect(status().isForbidden());
                chats.deleteChat(fixture.chatId(), fixture.peer().getId(), false);
                mvc.perform(get(path).param("preview", "true").header("Authorization", fixture.peerBearer()))
                    .andExpect(status().isForbidden());
                assertFalse(owner.isDone(), "Denied HTTP requests did not consume the active representation");
            } finally { release.countDown(); }
            assertNotNull(owner.get(3, java.util.concurrent.TimeUnit.SECONDS));
        }
    }

    @AfterEach void removeSyntheticUploads() throws Exception {
        for (Path path : createdFiles) Files.deleteIfExists(path);
    }

    @Test void imageMetadataOffersProtectedPreviewAndDefaultDownloadKeepsOriginalBytes() throws Exception {
        var fixture = conversation();
        for (String format : new String[]{"png", "jpeg"}) {
            byte[] original = image(900, 600, format);
            assertTrue(original.length >= 128 * 1024, "Fixture must exercise the preview size threshold");
            String mime = "image/" + format;
            JsonNode uploaded = upload(fixture, "image." + format, mime, original);
            String path = uploaded.path("url").asText();
            assertEquals(path + "?preview=true", uploaded.path("previewUrl").asText());
            mvc.perform(get(path).header("Authorization", fixture.peerBearer()))
                .andExpect(status().isOk()).andExpect(content().contentType(mime))
                .andExpect(content().bytes(original));
            byte[] preview = mvc.perform(get(path).param("preview", "true")
                    .header("Authorization", fixture.peerBearer()))
                .andExpect(status().isOk()).andExpect(content().contentType(mime))
                .andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andReturn().getResponse().getContentAsByteArray();
            var decoded = ImageIO.read(new ByteArrayInputStream(preview));
            assertNotNull(decoded);
            assertEquals(320, decoded.getWidth());
            assertEquals(213, decoded.getHeight());
            assertTrue(preview.length < original.length);
            assertTrue(preview.length <= 512 * 1024);
            System.out.println("ATTACHMENT PREVIEW format=" + format + " sourceBytes=" + original.length
                + " previewBytes=" + preview.length);
            mvc.perform(get("/api/chats/" + fixture.chatId() + "/messages/page")
                    .header("Authorization", fixture.peerBearer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("items[?(@.id == " + uploaded.path("messageId").asLong()
                    + ")].attachments[0].previewUrl").value(org.hamcrest.Matchers.contains(path + "?preview=true")));
            mvc.perform(head(path).param("preview", "true").header("Authorization", fixture.peerBearer()))
                .andExpect(status().isOk()).andExpect(header().longValue("Content-Length", preview.length));
        }
    }

    @Test void previewEnforcesAuthenticationMembershipAndHistoryClearingBeforeReadingBytes() throws Exception {
        var fixture = conversation();
        JsonNode uploaded = upload(fixture, "private.png", "image/png", image(900, 600, "png"));
        String path = uploaded.path("url").asText();
        var stranger = user();
        // A corrupt encrypted source would fail decryption: denials must happen first.
        Path encrypted = Path.of(attachments.findById(uploaded.path("id").asLong()).orElseThrow().getFilePath());
        byte[] saved = Files.readAllBytes(encrypted);
        saved[saved.length - 1] ^= 1;
        Files.write(encrypted, saved);
        mvc.perform(get(path).param("preview", "true")).andExpect(status().isUnauthorized());
        mvc.perform(get(path).param("preview", "true").header("Authorization", bearer(stranger)))
            .andExpect(status().isForbidden());
        chats.deleteChat(fixture.chatId(), fixture.peer().getId(), false);
        mvc.perform(get(path).param("preview", "true").header("Authorization", fixture.peerBearer()))
            .andExpect(status().isForbidden());
        mvc.perform(get(path).param("preview", "true").header("Authorization", fixture.ownerBearer()))
            .andExpect(status().isUnprocessableEntity());
    }

    @Test void unsupportedSmallAndOversizeImagesDoNotAdvertisePreview() throws Exception {
        var fixture = conversation();
        JsonNode small = upload(fixture, "small.png", "image/png", image(100, 50, "png"));
        assertTrue(small.path("previewUrl").isMissingNode() || small.path("previewUrl").isNull());
        byte[] gif = image(500, 400, "gif");
        JsonNode unsupported = upload(fixture, "animation.gif", "image/gif", gif);
        assertTrue(unsupported.path("previewUrl").isMissingNode() || unsupported.path("previewUrl").isNull());
        assertOriginal(fixture, unsupported, gif);
        byte[] large = new byte[8 * 1024 * 1024 + 1];
        JsonNode oversized = upload(fixture, "large.png", "image/png", large);
        assertTrue(oversized.path("previewUrl").isMissingNode() || oversized.path("previewUrl").isNull());
        assertOriginal(fixture, oversized, large);
        // Stale/corrupt metadata must not remove the actual-byte read bound.
        var attachment = attachments.findById(oversized.path("id").asLong()).orElseThrow();
        attachment.setFileSize(128L * 1024);
        attachments.saveAndFlush(attachment);
        assertOriginal(fixture, oversized, large);
    }

    @Test void pngAnimationAndColourMetadataRetainOriginalRepresentation() throws Exception {
        var fixture = conversation();
        byte[] png = image(900, 600, "png");
        for (String chunk : new String[]{"acTL", "iCCP", "eXIf"}) {
            byte[] original = insertChunk(png, chunk);
            JsonNode uploaded = upload(fixture, "metadata.png", "image/png", original);
            assertOriginal(fixture, uploaded, original);
        }
    }

    @Test void corruptOrAlreadySmallDimensionCandidateFallsBackToOriginalBytes() throws Exception {
        var fixture = conversation();
        byte[] corrupt = new byte[128 * 1024];
        JsonNode uploaded = upload(fixture, "corrupt.png", "image/png", corrupt);
        assertOriginal(fixture, uploaded, corrupt);
        byte[] png = image(300, 300, "png");
        assertTrue(png.length >= 128 * 1024);
        JsonNode smallDimensions = upload(fixture, "small-dimensions.png", "image/png", png);
        assertOriginal(fixture, smallDimensions, png);
    }

    @Test void malformedPreviewMimeDoesNotConsumeDecryptionCapacityForOtherDownloads() throws Exception {
        var fixture = conversation();
        byte[] plain = "synthetic valid download".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        JsonNode valid = upload(fixture, "valid.txt", "text/plain", plain);
        for (String mime : new String[]{"invalid", "*/*", "image/*"}) {
            JsonNode malformed = upload(fixture, "invalid-type.bin", mime, new byte[]{1, 2, 3});
            assertEquals("application/octet-stream", malformed.path("contentType").asText());
            for (boolean preview : new boolean[]{false, true}) {
                for (int attempt = 0; attempt < 9; attempt++) {
                    mvc.perform(get(malformed.path("url").asText()).param("preview", Boolean.toString(preview))
                            .header("Authorization", fixture.peerBearer()))
                        .andExpect(status().isOk())
                        .andExpect(content().contentType("application/octet-stream"))
                        .andExpect(content().bytes(new byte[]{1, 2, 3}));
                }
                for (int attempt = 0; attempt < 9; attempt++) {
                    mvc.perform(get(valid.path("url").asText()).header("Authorization", fixture.peerBearer()))
                        .andExpect(status().isOk()).andExpect(content().bytes(plain));
                }
            }
        }
    }

    @Test void roundVideoCodecMimeIsNormalizedAndEncryptedBytesCanBeDownloadedByChatPeer() throws Exception {
        var fixture = conversation();
        byte[] original = new byte[]{0x1a, 0x45, (byte) 0xdf, (byte) 0xa3, 0x01, 0x02, 0x03};
        var file = new MockMultipartFile("file", "round-video.webm", "video/webm;codecs=vp8,opus", original);

        var response = mvc.perform(multipart("/api/chats/{chatId}/attachments", fixture.chatId())
                .file(file)
                .param("senderId", fixture.owner().getId().toString())
                .header("Authorization", fixture.ownerBearer()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("attachments[0].attachmentType").value("VIDEO"))
            .andExpect(jsonPath("attachments[0].contentType").value("video/webm"))
            .andReturn();

        JsonNode message = json.readTree(response.getResponse().getContentAsByteArray());
        String path = message.path("attachments").get(0).path("url").asText();
        createdFiles.add(Path.of(attachments.findByStoredName(message.path("attachments").get(0)
            .path("storedName").asText()).orElseThrow().getFilePath()));
        for (boolean preview : new boolean[]{false, true}) {
            mvc.perform(get(path).param("preview", Boolean.toString(preview))
                    .header("Authorization", fixture.peerBearer()))
                .andExpect(status().isOk())
                .andExpect(content().contentType("video/webm"))
                .andExpect(content().bytes(original));
        }

        var genericMime = new MockMultipartFile("file", "round-video.webm", "application/octet-stream", original);
        var inferred = mvc.perform(multipart("/api/chats/{chatId}/attachments", fixture.chatId())
                .file(genericMime)
                .param("senderId", fixture.owner().getId().toString())
                .header("Authorization", fixture.ownerBearer()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("attachments[0].attachmentType").value("VIDEO"))
            .andExpect(jsonPath("attachments[0].contentType").value("video/webm"))
            .andReturn();
        JsonNode inferredMessage = json.readTree(inferred.getResponse().getContentAsByteArray());
        String inferredPath = inferredMessage.path("attachments").get(0).path("url").asText();
        createdFiles.add(Path.of(attachments.findByStoredName(inferredMessage.path("attachments").get(0)
            .path("storedName").asText()).orElseThrow().getFilePath()));
        mvc.perform(get(inferredPath).header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk()).andExpect(content().contentType("video/webm"))
            .andExpect(content().bytes(original));
    }

    @Test void legacyVideoCodecMetadataDoesNotBreakChatHistoryOrProtectedDownload() throws Exception {
        var fixture = conversation();
        byte[] original = new byte[]{0x01, 0x02, 0x03};
        JsonNode uploaded = upload(fixture, "round-video.webm", "video/webm", original);
        var attachment = attachments.findById(uploaded.path("id").asLong()).orElseThrow();
        attachment.setContentType("video/webm;codecs=vp8,opus");
        attachments.saveAndFlush(attachment);

        mvc.perform(get("/api/chats/{chatId}/messages/page", fixture.chatId())
                .header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("items[?(@.id == " + uploaded.path("messageId").asLong()
                + ")].attachments[0].contentType").value(org.hamcrest.Matchers.contains("video/webm")));
        mvc.perform(get(uploaded.path("url").asText()).header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk()).andExpect(content().contentType("video/webm"))
            .andExpect(content().bytes(original));
    }

    @Test void roundVideoPosterAndMediaStatusArePrivateAndIndependentOfDownloads() throws Exception {
        var fixture = conversation();
        byte[] video = new byte[]{0x1a, 0x45, (byte) 0xdf, (byte) 0xa3, 0x01};
        byte[] poster = image(40, 40, "jpeg");
        var result = mvc.perform(multipart("/api/chats/{chatId}/attachments", fixture.chatId())
                .file(new MockMultipartFile("file", "round-video.webm", "video/webm", video))
                .file(new MockMultipartFile("poster", "poster.jpg", "image/jpeg", poster))
                .param("senderId", fixture.owner().getId().toString())
                .param("mediaDurationSeconds", "4")
                .header("Authorization", fixture.ownerBearer()))
            .andExpect(status().isOk()).andReturn();
        var message = json.readTree(result.getResponse().getContentAsByteArray());
        long messageId = message.path("id").asLong();
        var attachment = message.path("attachments").get(0);
        assertEquals(4, attachment.path("mediaDurationSeconds").asInt());
        String url = attachment.path("url").asText();
        String posterUrl = attachment.path("posterUrl").asText();
        assertFalse(posterUrl.isBlank());
        Path original = Path.of(attachments.findById(attachment.path("id").asLong()).orElseThrow().getFilePath());
        createdFiles.add(original);
        createdFiles.add(Path.of(original + ".poster.enc"));
        mvc.perform(get(posterUrl)).andExpect(status().isUnauthorized());
        mvc.perform(get(posterUrl).header("Authorization", bearer(user()))).andExpect(status().isForbidden());
        mvc.perform(get(posterUrl).header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk()).andExpect(content().contentType("image/jpeg"))
            .andExpect(content().bytes(poster));
        assertFalse(java.util.Arrays.equals(poster, Files.readAllBytes(Path.of(original + ".poster.enc"))));
        mvc.perform(get(url).header("Authorization", fixture.peerBearer())).andExpect(status().isOk())
            .andExpect(content().bytes(video));
        String page = "/api/chats/" + fixture.chatId() + "/messages/page";
        mvc.perform(get(page).header("Authorization", fixture.peerBearer()))
            .andExpect(jsonPath("items[0].mediaViewed").value(false));
        String statuses = "/api/chats/" + fixture.chatId() + "/media-views";
        mvc.perform(get(statuses).param("ids", Long.toString(messageId)).header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk()).andExpect(jsonPath("$." + messageId + ".mediaViewed").value(false));
        mvc.perform(get(statuses).param("ids", Long.toString(messageId)).header("Authorization", bearer(user())))
            .andExpect(status().isForbidden());
        String viewed = "/api/chats/" + fixture.chatId() + "/messages/" + messageId + "/media-view";
        mvc.perform(put(viewed)).andExpect(status().isUnauthorized());
        mvc.perform(put(viewed).header("Authorization", bearer(user()))).andExpect(status().isForbidden());
        mvc.perform(put(viewed).header("Authorization", fixture.ownerBearer())).andExpect(status().isForbidden());
        mvc.perform(put(viewed).header("Authorization", fixture.peerBearer())).andExpect(status().isOk());
        mvc.perform(put(viewed).header("Authorization", fixture.peerBearer())).andExpect(status().isOk());
        mvc.perform(get(page).header("Authorization", fixture.peerBearer()))
            .andExpect(jsonPath("items[0].mediaViewed").value(true));
        mvc.perform(get(page).header("Authorization", fixture.ownerBearer()))
            .andExpect(jsonPath("items[0].mediaViewedByRecipient").value(true));
        mvc.perform(get(statuses).param("ids", Long.toString(messageId)).header("Authorization", fixture.ownerBearer()))
            .andExpect(status().isOk()).andExpect(jsonPath("$." + messageId + ".mediaViewedByRecipient").value(true));
    }

    @Test void voiceStatusIsIndependentOfChatReadAndDownloadAndRespectsDeletion() throws Exception {
        var fixture = conversation();
        var uploaded = upload(fixture, "voice-message.webm", "audio/webm", new byte[]{1, 2, 3, 4});
        long messageId = uploaded.path("messageId").asLong();
        String page = "/api/chats/" + fixture.chatId() + "/messages/page";
        String status = "/api/chats/" + fixture.chatId() + "/messages/" + messageId + "/media-view";
        mvc.perform(post("/api/chats/{chatId}/read/{messageId}", fixture.chatId(), messageId)
                .header("Authorization", fixture.peerBearer())).andExpect(status().isOk());
        mvc.perform(get(uploaded.path("url").asText()).header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk());
        mvc.perform(get(page).header("Authorization", fixture.peerBearer()))
            .andExpect(jsonPath("items[0].mediaViewed").value(false));
        mvc.perform(put(status).header("Authorization", fixture.peerBearer())).andExpect(status().isOk());
        mvc.perform(get(page).header("Authorization", fixture.peerBearer()))
            .andExpect(jsonPath("items[0].mediaViewed").value(true));
        mvc.perform(get(page).header("Authorization", fixture.ownerBearer()))
            .andExpect(jsonPath("items[0].mediaViewedByRecipient").value(true));
        chats.deleteChat(fixture.chatId(), fixture.peer().getId(), false);
        mvc.perform(put(status).header("Authorization", fixture.peerBearer())).andExpect(status().isBadRequest());
        mvc.perform(get("/api/chats/{chatId}/media-views", fixture.chatId())
                .param("ids", Long.toString(messageId)).header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk()).andExpect(content().json("{}"));
    }

    private void assertOriginal(Conversation fixture, JsonNode uploaded, byte[] original) throws Exception {
        mvc.perform(get(uploaded.path("url").asText()).param("preview", "true")
                .header("Authorization", fixture.peerBearer()))
            .andExpect(status().isOk()).andExpect(content().bytes(original));
    }

    private JsonNode upload(Conversation fixture, String name, String mime, byte[] bytes) throws Exception {
        var message = chats.uploadAttachment(fixture.chatId(), fixture.owner().getId(),
            new MockMultipartFile("file", name, mime, bytes));
        createdFiles.add(Path.of(attachments.findById(message.getAttachments().getFirst().getId())
            .orElseThrow().getFilePath()));
        var attachment = json.valueToTree(message.getAttachments().getFirst());
        ((com.fasterxml.jackson.databind.node.ObjectNode) attachment).put("messageId", message.getId());
        return attachment;
    }

    private Conversation conversation() {
        User owner = user(), peer = user();
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(), peer.getPublicId())).getId();
        return new Conversation(chat, owner, peer, bearer(owner), bearer(peer));
    }

    private User user() {
        String name = "preview" + UUID.randomUUID().toString().replace("-", "");
        var user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }

    private String bearer(User user) { return "Bearer " + tokens.create(user); }

    private record Conversation(long chatId, User owner, User peer, String ownerBearer, String peerBearer) {}

    private static byte[] image(int width, int height, String format) throws Exception {
        var image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        try {
            var random = new Random(1411);
            for (int y = 0; y < height; y++) for (int x = 0; x < width; x++)
                image.setRGB(x, y, random.nextInt(0x1000000));
            var output = new ByteArrayOutputStream();
            assertTrue(ImageIO.write(image, format, output));
            return output.toByteArray();
        } finally { image.flush(); }
    }

    private static byte[] insertChunk(byte[] png, String type) throws Exception {
        var chunk = new ByteArrayOutputStream();
        chunk.write(type.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        chunk.write(new byte[]{0, 0, 0, 1, 0, 0, 0, 0});
        byte[] data = chunk.toByteArray();
        var crc = new CRC32(); crc.update(data);
        var output = new ByteArrayOutputStream();
        output.write(png, 0, 33);
        var writer = new java.io.DataOutputStream(output);
        writer.writeInt(8); writer.write(data); writer.writeInt((int) crc.getValue());
        output.write(png, 33, png.length - 33);
        return output.toByteArray();
    }
}
