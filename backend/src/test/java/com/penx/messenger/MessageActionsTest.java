package com.penx.messenger;

import com.penx.messenger.dto.*;
import com.penx.messenger.entity.User;
import com.penx.messenger.exception.*;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import java.util.List;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
class MessageActionsTest {
    @Autowired ChatService chats;
    @Autowired UserRepository users;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    @Test void editsQuotesAndBulkDeletionHonorPerViewerVisibility() {
        long a = user(), b = user();
        long chat = open(a, b);
        var original = new SendMessageRequest(chat, a, "original");
        original.setClientRequestId(UUID.randomUUID().toString());
        long id = chats.sendMessage(original).getId();
        var reply = new SendMessageRequest(chat, a, "reply");
        reply.setReplyToMessageId(id);
        long replyId = chats.sendMessage(reply).getId();
        assertEquals(1, chats.editMessage(chat, a, id, "edited", 0L).getVersion());
        assertThrows(MessageConflictException.class, () -> chats.editMessage(chat, a, id, "stale", 0L));
        assertEquals(id, chats.sendMessage(original).getId());
        chats.setPinnedMessage(chat, b, id);
        var before = chats.getMessagesAround(chat, b, replyId);
        assertEquals("edited", before.pinnedMessage().text());
        assertThrows(BadRequestException.class, () -> chats.deleteMessages(chat, b, List.of(id, Long.MAX_VALUE), false));
        assertEquals(2, chats.getChatMessages(chat, b).size());
        chats.deleteMessages(chat, b, List.of(id), false);
        chats.deleteMessages(chat, b, List.of(id), false);
        var after = chats.getMessagesAround(chat, b, replyId);
        assertEquals(before.historyRevision() + 1, after.historyRevision());
        assertNull(after.pinnedMessage());
        assertTrue(after.items().getFirst().getReply().unavailable());
        assertNull(after.items().getFirst().getReply().text());
        assertEquals(before.historyRevision(), chats.getMessagesAround(chat, a, replyId).historyRevision());
        chats.deleteMessages(chat, b, List.of(replyId), true);
        assertEquals(id, chats.getChat(chat, a).getLastMessageId());
        assertNull(chats.getChat(chat, b).getLastMessageId());
        chats.deleteChat(chat, a, true);
    }

    @Test void forwardedAttachmentHasIndependentProtectedBytesAndIdempotentReplay() throws Exception {
        long a = user(), b = user(), c = user();
        long source = open(a, b), destination = open(a, c);
        byte[] bytes = {17, 29, 42};
        var upload = new MockMultipartFile("file", "synthetic.bin", "application/octet-stream", bytes);
        var original = chats.uploadAttachment(source, b, upload);
        String originalName = original.getAttachments().getFirst().getStoredName();
        String key = UUID.randomUUID().toString();
        var ids = List.of(original.getId());
        var copied = chats.forwardMessages(source, destination, a, ids, key).messages().getFirst();
        assertTrue(copied.isForwarded());
        assertEquals(b, copied.getForwardedAuthorId());
        var replay = chats.forwardMessages(source, destination, a, ids, key);
        assertFalse(replay.created());
        assertEquals(copied.getId(), replay.messages().getFirst().getId());
        assertThrows(MessageConflictException.class, () -> chats.forwardMessages(source, destination, a, List.of(Long.MAX_VALUE), key));
        String copiedName = copied.getAttachments().getFirst().getStoredName();
        assertNotEquals(originalName, copiedName);
        assertThrows(org.springframework.security.access.AccessDeniedException.class, () -> chats.requireAttachmentAccess(originalName, c));
        chats.deleteMessages(source, a, ids, false);
        assertThrows(org.springframework.security.access.AccessDeniedException.class, () -> chats.requireAttachmentAccess(originalName, a));
        chats.deleteMessages(source, b, ids, true);
        chats.requireAttachmentAccess(copiedName, c);
        try (var stream = chats.loadAttachmentAsResource(copiedName).getInputStream()) {
            assertArrayEquals(bytes, stream.readAllBytes());
        }
        chats.deleteChat(destination, a, true);
    }

    @Test void rollbackFlagDeniesNewActionsWhileKeepingExistingHides() throws Exception {
        long a = user(), b = user();
        long chat = open(a, b);
        long id = chats.sendMessage(new SendMessageRequest(chat, a, "already hidden")).getId();
        chats.deleteMessages(chat, b, List.of(id), false);
        var actor = org.mockito.Mockito.mock(com.penx.messenger.service.CurrentUser.class);
        org.mockito.Mockito.when(actor.id()).thenReturn(b);
        var controller = new com.penx.messenger.controller.ChatController(chats, actor,
            org.mockito.Mockito.mock(com.penx.messenger.service.PushNotificationService.class));
        org.springframework.test.util.ReflectionTestUtils.setField(controller, "messageActionsEnabled", false);
        var mvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller)
            .setControllerAdvice(new com.penx.messenger.exception.GlobalExceptionHandler()).build();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
            .get("/api/chats/{chatId}/messages/page", chat))
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.items.length()").value(0));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
            .post("/api/chats/{chatId}/messages/delete", chat).contentType("application/json")
            .content("{\"ids\":[" + id + "],\"forEveryone\":false}"))
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isForbidden());
    }

    @Test void forwardedAttributionSurvivesReforwardWithoutRevealingHiddenAuthor() {
        long a = user(), b = user(), c = user(), d = user();
        long source = open(a, b), destination = open(a, c), next = open(c, d);
        var original = chats.sendMessage(new SendMessageRequest(source, b, "forwarded text"));
        var ids = List.of(original.getId());
        String visibleKey = UUID.randomUUID().toString();
        String hiddenKey = UUID.randomUUID().toString();
        var visible = chats.forwardMessages(source, destination, a, ids, visibleKey).messages().getFirst();
        var hidden = chats.forwardMessages(source, destination, a, ids, hiddenKey, true).messages().getFirst();
        assertEquals(original.getSender().getUsername(), visible.getForwardedAuthorName());
        assertNull(hidden.getForwardedAuthorName());
        assertNull(hidden.getForwardedAuthorId());
        assertEquals(b, visible.getForwardedAuthorId());
        assertEquals(visible.getId(),
            chats.forwardMessages(source, destination, a, ids, visibleKey, false).messages().getFirst().getId());
        assertEquals(hidden.getId(),
            chats.forwardMessages(source, destination, a, ids, hiddenKey, true).messages().getFirst().getId());
        assertThrows(MessageConflictException.class,
            () -> chats.forwardMessages(source, destination, a, ids, hiddenKey, false));

        var forwarded = chats.forwardMessages(destination, next, c, List.of(visible.getId(), hidden.getId()),
            UUID.randomUUID().toString(), false).messages();
        assertEquals(original.getSender().getUsername(), forwarded.getFirst().getForwardedAuthorName());
        assertNull(forwarded.getLast().getForwardedAuthorName());
        assertEquals(b, forwarded.getFirst().getForwardedAuthorId());
        assertNull(forwarded.getLast().getForwardedAuthorId());
        var history = chats.getChatMessages(next, d);
        assertEquals(original.getSender().getUsername(), history.getFirst().getForwardedAuthorName());
        assertNull(history.getLast().getForwardedAuthorName());
        assertEquals(b, history.getFirst().getForwardedAuthorId());
        assertNull(history.getLast().getForwardedAuthorId());

        jdbc.update("update messages set forwarded_author_id = null where id = ?", visible.getId());
        var legacyCopy = chats.forwardMessages(destination, next, c, List.of(visible.getId()),
            UUID.randomUUID().toString(), false).messages().getFirst();
        // A legacy forward without an author ID must not expose an unverifiable name.
        assertNull(legacyCopy.getForwardedAuthorName());
        assertNull(legacyCopy.getForwardedAuthorId());
    }

    private long user() {
        String name = "ma_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        User user = new User();
        user.setUsername(name);
        user.setPublicId(name);
        user.setEmail(name + "@test.invalid");
        user.setPassword("synthetic");
        return users.saveAndFlush(user).getId();
    }

    private long open(long a, long b) {
        return chats.openPrivateChat(new OpenPrivateChatRequest(a, users.findById(b).orElseThrow().getPublicId())).getId();
    }
}
