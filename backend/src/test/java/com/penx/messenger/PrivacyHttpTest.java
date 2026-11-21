package com.penx.messenger;

import com.penx.messenger.dto.*;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import java.time.LocalDate;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PrivacyHttpTest {
    @Autowired MockMvc mvc;
    @Autowired ChatService chats;
    @Autowired UserRepository users;
    @Autowired TokenService tokens;

    @Test void profilePresenceAndForwardLinkRespectAudienceAndDenyPrecedence() throws Exception {
        User owner = user("privacy_owner"), peer = user("privacy_peer"), stranger = user("privacy_stranger");
        String ownerAuth = "Bearer " + tokens.create(owner);
        String peerAuth = "Bearer " + tokens.create(peer);
        String strangerAuth = "Bearer " + tokens.create(stranger);
        long source = chats.openPrivateChat(new OpenPrivateChatRequest(peer.getId(), owner.getPublicId())).getId();
        long destination = chats.openPrivateChat(new OpenPrivateChatRequest(peer.getId(), stranger.getPublicId())).getId();
        String profile = "/api/users/" + owner.getId() + "/public-profile";
        rule(ownerAuth, "email", "CONTACTS", "", "");
        rule(ownerAuth, "bio", "EVERYONE", peer.getId().toString(), peer.getId().toString());
        rule(ownerAuth, "birthday", "NOBODY", "", "");
        rule(ownerAuth, "avatar", "NOBODY", "", "");
        rule(ownerAuth, "presence", "NOBODY", "", "");
        rule(ownerAuth, "forward", "CONTACTS", "", "");
        mvc.perform(get("/api/users/me/privacy").header("Authorization", ownerAuth))
            .andExpect(status().isOk()).andExpect(jsonPath("$.email.audience").value("CONTACTS"));
        mvc.perform(get(profile).header("Authorization", peerAuth)).andExpect(status().isOk())
            .andExpect(jsonPath("$.email").isEmpty()).andExpect(jsonPath("$.bio").isEmpty())
            .andExpect(jsonPath("$.birthDate").isEmpty()).andExpect(jsonPath("$.avatarUrl").isEmpty());
        mvc.perform(get("/api/users/" + owner.getId() + "/avatar").header("Authorization", peerAuth))
            .andExpect(status().isNotFound());
        mvc.perform(post("/api/presence/heartbeat").header("Authorization", ownerAuth)).andExpect(status().isNoContent());
        mvc.perform(get("/api/presence/" + owner.getId()).header("Authorization", peerAuth))
            .andExpect(status().isOk()).andExpect(jsonPath("$.restricted").value(true))
            .andExpect(jsonPath("$.online").value(false)).andExpect(jsonPath("$.lastSeenAt").isEmpty());
        mvc.perform(get("/api/presence/" + owner.getId()).header("Authorization", ownerAuth))
            .andExpect(status().isOk()).andExpect(jsonPath("$.lastSeenAt").isString());

        var original = chats.sendMessage(new SendMessageRequest(source, owner.getId(), "synthetic"));
        mvc.perform(get(profile).header("Authorization", peerAuth)).andExpect(status().isOk())
            .andExpect(jsonPath("$.email").value(owner.getEmail())).andExpect(jsonPath("$.bio").isEmpty());
        mvc.perform(get(profile).header("Authorization", strangerAuth)).andExpect(status().isOk())
            .andExpect(jsonPath("$.email").isEmpty());
        var copied = chats.forwardMessages(source, destination, peer.getId(), java.util.List.of(original.getId()),
            UUID.randomUUID().toString()).messages().getFirst();
        assertEquals(owner.getId(), copied.getForwardedAuthorId());
        var projected = chats.getChatMessages(destination, stranger.getId()).getFirst();
        assertNull(projected.getForwardedAuthorId());
        assertEquals(owner.getUsername(), projected.getForwardedAuthorName());
    }

    @Test void chatPreviewsReflectActualAudioAttachmentType() {
        User sender = user("attachment_kind_sender"), peer = user("attachment_kind_peer");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(sender.getId(), peer.getPublicId())).getId();
        assertNull(chats.getChat(chat, peer.getId()).getLastAttachmentType());
        var fixture = new org.springframework.mock.web.MockMultipartFile("file", "voice.webm", "audio/webm", new byte[]{1, 2, 3});
        chats.uploadAttachment(chat, sender.getId(), fixture);
        assertEquals(com.penx.messenger.enums.AttachmentType.AUDIO, chats.getChat(chat, peer.getId()).getLastAttachmentType());
        assertEquals(com.penx.messenger.enums.AttachmentType.AUDIO, chats.getUserChats(peer.getId()).getFirst().getLastAttachmentType());
        chats.deleteChat(chat, sender.getId(), true);
    }

    private void rule(String bearer, String field, String audience, String allow, String deny) throws Exception {
        String body = "{\"audience\":\"%s\",\"allow\":[%s],\"deny\":[%s]}".formatted(audience, allow, deny);
        mvc.perform(put("/api/users/me/privacy/" + field).header("Authorization", bearer)
            .contentType("application/json").content(body)).andExpect(status().isOk());
    }

    private User user(String name) {
        User user = new User();
        user.setUsername(name);
        user.setPublicId(name);
        user.setEmail(name + "@legacy.invalid");
        user.setBio("synthetic bio");
        user.setBirthDate(LocalDate.of(1990, 1, 1));
        user.setAvatarUrl("data:image/png;base64,eA==");
        user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }
}
