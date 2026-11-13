package com.penx.messenger;

import com.penx.messenger.dto.*;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class ChatRegressionTest {
    @Autowired ChatService chats;
    @Autowired UserRepository users;
    @Autowired EntityManager em;
    @Autowired EntityManagerFactory emf;
    @Autowired com.penx.messenger.repository.ChatMemberRepository members;

    @Test void pushRecipientProjectionPreservesMuteAndSenderExclusion() {
        User a = user("push_sql_a"), b = user("push_sql_b");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        em.flush(); em.clear();
        assertEquals(java.util.List.of(b.getId()), members.findPushRecipientIds(chat, a.getId()));
        chats.setNotificationsMuted(chat, b.getId(), true);
        em.flush(); em.clear();
        assertTrue(members.findPushRecipientIds(chat, a.getId()).isEmpty());
        assertEquals(java.util.List.of(a.getId()), members.findPushRecipientIds(chat, b.getId()));
    }

    private User user(String name) {
        User u = new User(); u.setUsername(name); u.setPublicId(name);
        u.setEmail(name + "@test.invalid"); u.setPassword("test-only");
        return users.saveAndFlush(u);
    }

    private String attachment(long messageId) {
        String name = "acl-fixture-" + messageId + ".bin";
        em.persist(new com.penx.messenger.entity.Attachment(null,
            em.getReference(com.penx.messenger.entity.Message.class, messageId),
            "fixture.bin", name, "unused-test-path", "application/octet-stream", 3L,
            com.penx.messenger.enums.AttachmentType.FILE, java.time.LocalDateTime.now()));
        em.flush();
        return name;
    }

    @Test void attachmentAclRespectsMembershipAndPerUserClearBoundary() {
        User a = user("fileowner"); User b = user("filereader"); User outsider = user("fileoutsider");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        String old = attachment(chats.sendMessage(new SendMessageRequest(chat, a.getId(), "old file")).getId());
        assertDoesNotThrow(() -> chats.requireAttachmentAccess(old, a.getId()));
        assertDoesNotThrow(() -> chats.requireAttachmentAccess(old, b.getId()));
        assertThrows(org.springframework.security.access.AccessDeniedException.class,
            () -> chats.requireAttachmentAccess(old, outsider.getId()));
        chats.deleteChat(chat, b.getId(), false);
        assertThrows(org.springframework.security.access.AccessDeniedException.class,
            () -> chats.requireAttachmentAccess(old, b.getId()));
        assertDoesNotThrow(() -> chats.requireAttachmentAccess(old, a.getId()));
        String recent = attachment(chats.sendMessage(new SendMessageRequest(chat, a.getId(), "new file")).getId());
        assertDoesNotThrow(() -> chats.requireAttachmentAccess(recent, b.getId()));
        assertThrows(org.springframework.security.access.AccessDeniedException.class,
            () -> chats.requireAttachmentAccess(old, b.getId()));
    }

    @Test void missingAttachmentAndTraversalAreRejected() {
        User a = user("missingfile");
        assertThrows(com.penx.messenger.exception.BadRequestException.class,
            () -> chats.requireAttachmentAccess("nonexistent-acl-fixture", a.getId()));
        assertThrows(com.penx.messenger.exception.BadRequestException.class,
            () -> chats.loadAttachmentAsResource("../outside-fixture"));
    }

    @Test void emptyChatReadMutePinClearAndResume() {
        User a = user("a"); User b = user("b");
        long id = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), "b")).getId();
        assertEquals(id, chats.openPrivateChat(new OpenPrivateChatRequest(b.getId(), "a")).getId());
        assertTrue(chats.getUserChats(b.getId()).isEmpty());
        MessageResponse sent = chats.sendMessage(new SendMessageRequest(id, a.getId(), "hello"));
        assertEquals(1, chats.getUserChats(b.getId()).getFirst().getUnreadCount());
        chats.markRead(id, b.getId(), sent.getId());
        assertTrue(chats.getChatMessages(id, a.getId()).getFirst().isReadByRecipient());
        chats.setPinned(id, b.getId(), true); chats.setNotificationsMuted(id, b.getId(), true);
        var summary = chats.getUserChats(b.getId()).getFirst();
        assertTrue(summary.isPinned()); assertTrue(summary.isNotificationsMuted());
        chats.deleteChat(id, b.getId(), false);
        assertTrue(chats.getChatMessages(id, b.getId()).isEmpty());
        assertEquals(1, chats.getChatMessages(id, a.getId()).size());
        chats.sendMessage(new SendMessageRequest(id, a.getId(), "again"));
        assertEquals(1, chats.getChatMessages(id, b.getId()).size());
        assertFalse(chats.getUserChats(b.getId()).getFirst().isPinned());
    }

    @Test void historyQueryCountDoesNotGrowWithMessages() {
        User a = user("historya"); User b = user("historyb");
        long id = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        for (int i = 0; i < 120; i++) chats.sendMessage(new SendMessageRequest(id, a.getId(), "message " + i));
        em.flush(); em.clear();
        var stats = emf.unwrap(SessionFactory.class).getStatistics();
        stats.setStatisticsEnabled(true); stats.clear();
        assertEquals(120, chats.getChatMessages(id, b.getId()).size());
        long statements = stats.getPrepareStatementCount();
        System.out.println("AUDIT history(120) SQL statements=" + statements);
        assertTrue(statements <= 6, "History must batch attachments, actual SQL=" + statements);
        stats.setStatisticsEnabled(false);
    }

    @Test void pagesCoverHistoryWithoutOverlapAndRespectClearBoundary() {
        User a = user("pagea"); User b = user("pageb"); User outsider = user("outsider");
        long id = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        var ids = new java.util.ArrayList<Long>();
        for (int i = 0; i < 121; i++) ids.add(chats.sendMessage(new SendMessageRequest(id, a.getId(),
            i == 0 ? "https://example.invalid/old-link" : "message " + i)).getId());
        var latest = chats.getMessagePage(id, b.getId(), null, null, 50, null);
        assertEquals(ids.subList(71, 121), latest.items().stream().map(MessageResponse::getId).toList());
        assertTrue(latest.hasMore());
        var middle = chats.getMessagePage(id, b.getId(), latest.nextBefore(), null, 50, null);
        var oldest = chats.getMessagePage(id, b.getId(), middle.nextBefore(), null, 50, null);
        assertEquals(50, middle.items().size()); assertEquals(21, oldest.items().size());
        assertFalse(oldest.hasMore());
        assertEquals(ids.getFirst(), chats.getMessagePage(id, b.getId(), null, null, 50, "links").items().getFirst().getId());
        assertThrows(org.springframework.security.access.AccessDeniedException.class,
            () -> chats.getMessagePage(id, outsider.getId(), null, null, 50, null));
        assertThrows(com.penx.messenger.exception.BadRequestException.class,
            () -> chats.getMessagePage(id, b.getId(), 1L, 2L, 50, null));
        chats.deleteChat(id, b.getId(), false);
        assertTrue(chats.getMessagePage(id, b.getId(), null, null, 50, null).items().isEmpty());
        var sent = chats.sendMessage(new SendMessageRequest(id, a.getId(), "new"));
        var delta = chats.getMessagePage(id, b.getId(), null, ids.getLast(), 50, null);
        assertEquals(java.util.List.of(sent.getId()), delta.items().stream().map(MessageResponse::getId).toList());
        assertEquals(ids.getLast(), delta.clearedThroughMessageId());
    }

    @Test void chatListQueryCountDoesNotGrowWithDialogs() {
        User a = user("listowner");
        for (int i = 0; i < 12; i++) {
            User b = user("peer" + i);
            long id = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
            chats.sendMessage(new SendMessageRequest(id, b.getId(), "hello"));
        }
        em.flush(); em.clear();
        var stats = emf.unwrap(SessionFactory.class).getStatistics();
        stats.setStatisticsEnabled(true); stats.clear();
        assertEquals(12, chats.getUserChats(a.getId()).size());
        long statements = stats.getPrepareStatementCount();
        System.out.println("AUDIT chats(12) SQL statements=" + statements);
        assertTrue(statements <= 5, "List must use fixed query count, actual SQL=" + statements);
        stats.setStatisticsEnabled(false);
    }
}
