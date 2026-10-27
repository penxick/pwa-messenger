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

    private User user(String name) {
        User u = new User(); u.setUsername(name); u.setPublicId(name);
        u.setEmail(name + "@test.invalid"); u.setPassword("test-only");
        return users.saveAndFlush(u);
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
