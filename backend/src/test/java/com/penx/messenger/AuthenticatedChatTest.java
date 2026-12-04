package com.penx.messenger;

import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import com.penx.messenger.dto.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest @AutoConfigureMockMvc @ActiveProfiles("test") @Transactional
class AuthenticatedChatTest {
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    @Test void malformedMessageJsonIsClientErrorBehindAuthentication() throws Exception {
        String endpoint = "/api/chats/messages";
        mvc.perform(post(endpoint).contentType("application/json").content("{"))
            .andExpect(status().isUnauthorized());
        String bearer = "Bearer " + tokens.create(user("malformed_owner"));
        for (String body : java.util.List.of("{", "{\"chatId\":\"not-a-number\"}", "[]")) {
            mvc.perform(post(endpoint).header("Authorization", bearer).contentType("application/json").content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("message").value("Некорректное тело запроса"));
        }
    }
    private User user(String name) {
        var user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }
    @Test void encryptedAttachmentHonorsBearerMembershipAndPerUserDeletion() throws Exception {
        var a = user("fileowner"); var b = user("filepeer"); var outsider = user("filestranger");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        byte[] plain = "synthetic private attachment".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var file = new org.springframework.mock.web.MockMultipartFile("file", "fixture.txt", "text/plain", plain);
        String stranger = "Bearer " + tokens.create(outsider);
        mvc.perform(multipart("/api/chats/" + chat + "/attachments").file(file)
            .param("senderId", a.getId().toString()).header("Authorization", stranger))
            .andExpect(status().isForbidden());
        var message = chats.uploadAttachment(chat, a.getId(), file);
        String path = message.getAttachments().getFirst().getUrl();
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(get(path).header("Authorization", stranger)).andExpect(status().isForbidden());
        String owner = "Bearer " + tokens.create(a), peer = "Bearer " + tokens.create(b);
        mvc.perform(get(path).header("Authorization", peer)).andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andExpect(header().string("X-Content-Type-Options", "nosniff"))
            .andExpect(content().bytes(plain));
        chats.deleteChat(chat, b.getId(), false);
        mvc.perform(get(path).header("Authorization", peer)).andExpect(status().isForbidden());
        mvc.perform(get(path).header("Authorization", owner)).andExpect(status().isOk())
            .andExpect(content().bytes(plain));
        chats.sendMessage(new SendMessageRequest(chat, a.getId(), "new conversation activity"));
        mvc.perform(get(path).header("Authorization", peer)).andExpect(status().isForbidden());
        mvc.perform(get("/api/chats/" + chat + "/messages/page").header("Authorization", peer))
            .andExpect(status().isOk()).andExpect(jsonPath("items.length()").value(1))
            .andExpect(jsonPath("items[0].text").value("new conversation activity"));
    }
    @Test void outsiderCannotReadChatHeaderOrChangeChatControls() throws Exception {
        var owner = user("acl_control_owner");
        var peer = user("acl_control_peer");
        var outsider = user("acl_control_outsider");
        long chatId = chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(), peer.getPublicId())).getId();
        long messageId = chats.sendMessage(new SendMessageRequest(chatId, owner.getId(), "synthetic")).getId();
        String path = "/api/chats/" + chatId;
        String foreign = "Bearer " + tokens.create(outsider);
        String member = "Bearer " + tokens.create(peer);
        mvc.perform(get(path).header("Authorization", foreign)).andExpect(status().isForbidden());
        mvc.perform(get(path + "/messages").header("Authorization", foreign)).andExpect(status().isForbidden());
        mvc.perform(put(path + "/pin").header("Authorization", foreign)
            .contentType("application/json").content("{\"pinned\":true}")).andExpect(status().isForbidden());
        mvc.perform(put(path + "/mute").header("Authorization", foreign)
            .contentType("application/json").content("{\"muted\":true}")).andExpect(status().isForbidden());
        mvc.perform(delete(path).param("forEveryone", "true").header("Authorization", foreign))
            .andExpect(status().isForbidden());
        mvc.perform(get(path).header("Authorization", member)).andExpect(status().isOk())
            .andExpect(jsonPath("pinned").value(false)).andExpect(jsonPath("notificationsMuted").value(false));
        mvc.perform(get(path + "/messages").header("Authorization", member)).andExpect(status().isOk())
            .andExpect(jsonPath("$[0].id").value(messageId));
    }

    @Test void numericTargetReusesPrivateChatAndRequiresMatchingActor() throws Exception {
        var a = user("numeric_owner");
        var b = user("numeric_peer");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        long message = chats.sendMessage(new SendMessageRequest(chat, a.getId(), "existing history")).getId();
        String path = "/api/chats/private/open";
        var actorAndTarget = "{\"currentUserId\":%d,\"targetUserId\":%d}";
        var bearerA = "Bearer " + tokens.create(a);
        var bearerB = "Bearer " + tokens.create(b);

        for (int i = 0; i < 2; i++) {
            mvc.perform(post(path).header("Authorization", bearerA).contentType("application/json")
                .content(actorAndTarget.formatted(a.getId(), b.getId())))
                .andExpect(status().isOk()).andExpect(jsonPath("id").value(chat));
        }
        mvc.perform(post(path).header("Authorization", bearerB).contentType("application/json")
            .content(actorAndTarget.formatted(b.getId(), a.getId())))
            .andExpect(status().isOk()).andExpect(jsonPath("id").value(chat));
        mvc.perform(get("/api/chats/" + chat + "/messages").header("Authorization", bearerB))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(message));
        mvc.perform(post(path).header("Authorization", bearerA).contentType("application/json")
            .content(actorAndTarget.formatted(a.getId(), a.getId())))
            .andExpect(status().isBadRequest());
        mvc.perform(post(path).header("Authorization", bearerA).contentType("application/json")
            .content(actorAndTarget.formatted(b.getId(), a.getId())))
            .andExpect(status().isForbidden());
        mvc.perform(post(path).header("Authorization", bearerA).contentType("application/json")
            .content("{\"currentUserId\":%d,\"targetUserId\":%d,\"targetUserPublicId\":\"%s\"}"
                .formatted(a.getId(), b.getId(), b.getPublicId())))
            .andExpect(status().isBadRequest());
    }

    @Test void realBearerAuthenticationEnforcesChatMembership() throws Exception {
        var a = user("authowner"); var b = user("authpeer"); var outsider = user("authoutsider");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        long message = chats.sendMessage(new SendMessageRequest(chat, a.getId(), "private fixture")).getId();
        String path = "/api/chats/" + chat + "/messages/page";
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(get(path).header("Authorization", "Bearer malformed")).andExpect(status().isUnauthorized());
        mvc.perform(get(path).header("Authorization", "Bearer " + tokens.create(b)))
            .andExpect(status().isOk()).andExpect(jsonPath("items[0].text").value("private fixture"));
        String stranger = "Bearer " + tokens.create(outsider);
        mvc.perform(get(path).header("Authorization", stranger)).andExpect(status().isForbidden());
        mvc.perform(post("/api/chats/" + chat + "/read/" + message).header("Authorization", stranger)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/chats/" + chat).header("Authorization", stranger)).andExpect(status().isForbidden());
        mvc.perform(get("/api/users/" + a.getId() + "/profile").header("Authorization", stranger)).andExpect(status().isForbidden());
        mvc.perform(get(path).header("Authorization", "Bearer " + tokens.create(a)))
            .andExpect(status().isOk()).andExpect(jsonPath("items[0].id").value(message));
    }
}
