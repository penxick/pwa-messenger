package com.penx.messenger;

import com.penx.messenger.dto.*;
import com.penx.messenger.entity.User;
import com.penx.messenger.entity.UserPrivacyRule;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.PrivacyService;
import com.penx.messenger.service.TokenService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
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
    @Autowired PrivacyService privacy;
    @Autowired EntityManager entityManager;

    @Test void profilePresenceAndForwardLinkRespectAudienceAndDenyPrecedence() throws Exception {
        User owner = user("privacy_owner"), peer = user("privacy_peer"), stranger = user("privacy_stranger");
        String ownerAuth = "Bearer " + tokens.create(owner);
        String peerAuth = "Bearer " + tokens.create(peer);
        String strangerAuth = "Bearer " + tokens.create(stranger);
        long source = chats.openPrivateChat(new OpenPrivateChatRequest(peer.getId(), owner.getPublicId())).getId();
        long destination = chats.openPrivateChat(new OpenPrivateChatRequest(peer.getId(), stranger.getPublicId())).getId();
        String profile = "/api/users/" + owner.getId() + "/public-profile";
        rule(ownerAuth, "email", "NOBODY", "", "");
        rule(ownerAuth, "bio", "EVERYONE", peer.getId().toString(), peer.getId().toString());
        rule(ownerAuth, "birthday", "NOBODY", "", "");
        rule(ownerAuth, "avatar", "NOBODY", "", "");
        rule(ownerAuth, "presence", "NOBODY", "", "");
        rule(ownerAuth, "forward", "EVERYONE", "", "");
        mvc.perform(get("/api/users/me/privacy").header("Authorization", ownerAuth))
            .andExpect(status().isOk()).andExpect(jsonPath("$.email.audience").value("NOBODY"));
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
            .andExpect(jsonPath("$.email").isEmpty()).andExpect(jsonPath("$.bio").isEmpty());
        mvc.perform(get(profile).header("Authorization", strangerAuth)).andExpect(status().isOk())
            .andExpect(jsonPath("$.email").isEmpty());
        var copied = chats.forwardMessages(source, destination, peer.getId(), java.util.List.of(original.getId()),
            UUID.randomUUID().toString()).messages().getFirst();
        assertEquals(owner.getId(), copied.getForwardedAuthorId());
        var projected = chats.getChatMessages(destination, stranger.getId()).getFirst();
        assertEquals(owner.getId(), projected.getForwardedAuthorId());
        assertEquals(owner.getUsername(), projected.getForwardedAuthorName());
    }

    @Test void privacyChangesRefreshExistingForwardedMessagesAndKeepHiddenAttributionHidden() throws Exception {
        User author = user("forward_privacy_author"), forwarder = user("forward_privacy_forwarder");
        User recipient = user("forward_privacy_recipient"), nextRecipient = user("forward_privacy_next");
        long source = chats.openPrivateChat(new OpenPrivateChatRequest(author.getId(), forwarder.getPublicId())).getId();
        long firstDestination = chats.openPrivateChat(new OpenPrivateChatRequest(forwarder.getId(), recipient.getPublicId())).getId();
        long secondDestination = chats.openPrivateChat(new OpenPrivateChatRequest(recipient.getId(), nextRecipient.getPublicId())).getId();

        var original = chats.sendMessage(new SendMessageRequest(source, author.getId(), "synthetic forward"));
        var firstCopy = chats.forwardMessages(source, firstDestination, forwarder.getId(),
            java.util.List.of(original.getId()), UUID.randomUUID().toString()).messages().getFirst();
        assertEquals(author.getId(), firstCopy.getForwardedAuthorId());
        assertEquals(author.getUsername(), firstCopy.getForwardedAuthorName());

        var secondCopy = chats.forwardMessages(firstDestination, secondDestination, recipient.getId(),
            java.util.List.of(firstCopy.getId()), UUID.randomUUID().toString()).messages().getFirst();
        assertEquals(author.getId(), secondCopy.getForwardedAuthorId());
        assertEquals(author.getUsername(), secondCopy.getForwardedAuthorName());
        long beforeFirstRevision = chats.getMessagePage(firstDestination, recipient.getId(), null, null, 50, "").historyRevision();
        long beforeSecondRevision = chats.getMessagePage(secondDestination, nextRecipient.getId(), null, null, 50, "").historyRevision();

        privacy.update(author.getId(), PrivacyService.FORWARD,
            new PrivacyService.Rule(PrivacyService.Audience.NOBODY, java.util.List.of(), java.util.List.of()));

        var firstPage = chats.getMessagePage(firstDestination, recipient.getId(), null, null, 50, "");
        var secondPage = chats.getMessagePage(secondDestination, nextRecipient.getId(), null, null, 50, "");
        assertTrue(firstPage.historyRevision() > beforeFirstRevision);
        assertTrue(secondPage.historyRevision() > beforeSecondRevision);
        assertNull(firstPage.items().getFirst().getForwardedAuthorId());
        assertNull(firstPage.items().getFirst().getForwardedAuthorName());
        assertNull(secondPage.items().getFirst().getForwardedAuthorId());
        assertNull(secondPage.items().getFirst().getForwardedAuthorName());

        var thirdDestination = chats.openPrivateChat(new OpenPrivateChatRequest(nextRecipient.getId(), author.getPublicId())).getId();
        var hiddenCopy = chats.forwardMessages(secondDestination, thirdDestination, nextRecipient.getId(),
            java.util.List.of(secondCopy.getId()), UUID.randomUUID().toString()).messages().getFirst();
        assertNull(hiddenCopy.getForwardedAuthorId());
        assertNull(hiddenCopy.getForwardedAuthorName());
    }

    @Test void everyPrivacyFieldPersistsAndHonorsAudienceAllowAndDenyRules() {
        User owner = user("privacy_matrix_owner"), contact = user("privacy_matrix_contact");
        User stranger = user("privacy_matrix_stranger");
        long relationship = chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(), contact.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(relationship, owner.getId(), "synthetic contact relation"));
        var fields = java.util.List.of(PrivacyService.PRESENCE, PrivacyService.EMAIL, PrivacyService.BIRTHDAY,
            PrivacyService.FORWARD, PrivacyService.AVATAR, PrivacyService.BIO);

        for (String field : fields) {
            privacy.update(owner.getId(), field,
                new PrivacyService.Rule(PrivacyService.Audience.EVERYONE, java.util.List.of(), java.util.List.of()));
            assertTrue(privacy.visibleOwners(contact.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);
            assertTrue(privacy.visibleOwners(stranger.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);

            privacy.update(owner.getId(), field,
                new PrivacyService.Rule(PrivacyService.Audience.EVERYONE, java.util.List.of(), java.util.List.of(contact.getId())));
            assertFalse(privacy.visibleOwners(contact.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);
            assertTrue(privacy.visibleOwners(stranger.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);

            privacy.update(owner.getId(), field,
                new PrivacyService.Rule(PrivacyService.Audience.EVERYONE,
                    java.util.List.of(contact.getId()), java.util.List.of(contact.getId())));
            assertFalse(privacy.visibleOwners(contact.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);

            privacy.update(owner.getId(), field,
                new PrivacyService.Rule(PrivacyService.Audience.NOBODY, java.util.List.of(stranger.getId()), java.util.List.of()));
            assertFalse(privacy.visibleOwners(contact.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);
            assertTrue(privacy.visibleOwners(stranger.getId(), java.util.List.of(owner.getId()), field).contains(owner.getId()), field);
            assertEquals(new PrivacyService.Rule(PrivacyService.Audience.NOBODY,
                    java.util.List.of(stranger.getId()), java.util.List.of()),
                privacy.getSettings(owner.getId()).get(field));
        }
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

    @Test void incomingLegacyContactsAudienceIsRejectedWithoutPersistingExceptions() throws Exception {
        User owner = user("privacy_legacy_input_owner");
        User allowed = user("privacy_legacy_input_allowed");
        User denied = user("privacy_legacy_input_denied");
        String bearer = "Bearer " + tokens.create(owner);
        String body = "{\"audience\":\"CONTACTS\",\"allow\":[%d,%d],\"deny\":[%d]}"
            .formatted(allowed.getId(), denied.getId(), denied.getId());

        mvc.perform(put("/api/users/me/privacy/birthday").header("Authorization", bearer)
                .contentType("application/json").content(body))
            .andExpect(status().isBadRequest());

        assertEquals(new PrivacyService.Rule(PrivacyService.Audience.EVERYONE, java.util.List.of(), java.util.List.of()),
            privacy.getSettings(owner.getId()).get(PrivacyService.BIRTHDAY));
    }

    @Test @Transactional void storedLegacyContactsAudienceReadsAsNobodyWithExceptionsIntact() throws Exception {
        User owner = user("privacy_legacy_stored_owner"), contact = user("privacy_legacy_stored_contact");
        User allowed = user("privacy_legacy_stored_allowed"), denied = user("privacy_legacy_stored_denied");
        long relationship = chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(), contact.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(relationship, owner.getId(), "synthetic contact history"));

        UserPrivacyRule row = new UserPrivacyRule(owner.getId(), PrivacyService.BIRTHDAY);
        row.audience = "CONTACTS";
        row.allowIds = allowed.getId() + "," + denied.getId();
        row.denyIds = denied.getId().toString();
        entityManager.persist(row);
        entityManager.flush();
        entityManager.clear();
        String bearer = "Bearer " + tokens.create(owner);

        mvc.perform(get("/api/users/me/privacy").header("Authorization", bearer))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.birthday.audience").value("NOBODY"))
            .andExpect(jsonPath("$.birthday.allow[0]").value(allowed.getId()))
            .andExpect(jsonPath("$.birthday.allow[1]").value(denied.getId()))
            .andExpect(jsonPath("$.birthday.deny[0]").value(denied.getId()));
        assertFalse(privacy.visibleOwners(contact.getId(), java.util.List.of(owner.getId()),
            PrivacyService.BIRTHDAY).contains(owner.getId()));
        assertTrue(privacy.visibleOwners(allowed.getId(), java.util.List.of(owner.getId()),
            PrivacyService.BIRTHDAY).contains(owner.getId()));
        assertFalse(privacy.visibleOwners(denied.getId(), java.util.List.of(owner.getId()),
            PrivacyService.BIRTHDAY).contains(owner.getId()));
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
