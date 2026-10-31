package com.penx.messenger;

import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
class ChatConcurrencyTest {
    @Autowired ChatService chats;
    @Autowired UserRepository users;
    @Autowired com.penx.messenger.repository.ChatMemberRepository members;

    private <T> List<T> concurrently(List<Callable<T>> work) throws Exception {
        var ready = new CountDownLatch(work.size());
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(work.size())) {
            var futures = new ArrayList<Future<T>>();
            for (var task : work) futures.add(executor.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("Start timeout");
                return task.call();
            }));
            try { assertTrue(ready.await(10, TimeUnit.SECONDS)); } finally { start.countDown(); }
            var results = new ArrayList<T>();
            for (var future : futures) results.add(future.get(20, TimeUnit.SECONDS));
            return results;
        }
    }

    @Test void concurrentSendsPreserveEveryMessageAndReadCursorNeverRegresses() throws Exception {
        User a = user("senda"), b = user("sendb");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        var sends = new ArrayList<Callable<Long>>();
        for (int i = 0; i < 6; i++) {
            String text = "parallel-" + i;
            sends.add(() -> chats.sendMessage(new com.penx.messenger.dto.SendMessageRequest(chat, a.getId(), text)).getId());
        }
        List<Long> ids = concurrently(sends);
        assertEquals(6, new HashSet<>(ids).size());
        var messages = chats.getChatMessages(chat, b.getId());
        assertEquals(new HashSet<>(ids), messages.stream().map(message -> message.getId()).collect(java.util.stream.Collectors.toSet()));
        assertEquals(6, messages.stream().map(message -> message.getText()).distinct().count());
        var reads = new ArrayList<Callable<Boolean>>();
        for (Long id : ids) reads.add(() -> { chats.markRead(chat, b.getId(), id); return true; });
        concurrently(reads);
        chats.markRead(chat, b.getId(), Collections.min(ids));
        var member = members.findByChatId(chat).stream().filter(item -> item.getUser().getId().equals(b.getId())).findFirst().orElseThrow();
        assertEquals(Collections.max(ids), member.getLastReadMessageId());
    }

    private User user(String prefix) {
        String name = prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        User user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("test-only");
        return users.saveAndFlush(user);
    }

    @Test void simultaneousOppositeDirectionOpensReturnOneConversation() throws Exception {
        User a = user("racea"), b = user("raceb");
        var ready = new CountDownLatch(6);
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(6)) {
            var futures = new ArrayList<Future<Long>>();
            for (int i = 0; i < 6; i++) {
                boolean reverse = i % 2 == 0;
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("Start timeout");
                    return chats.openPrivateChat(new OpenPrivateChatRequest(
                        reverse ? b.getId() : a.getId(), reverse ? a.getPublicId() : b.getPublicId())).getId();
                }));
            }
            try { assertTrue(ready.await(10, TimeUnit.SECONDS)); } finally { start.countDown(); }
            Set<Long> ids = new HashSet<>();
            for (var future : futures) ids.add(future.get(20, TimeUnit.SECONDS));
            assertEquals(1, ids.size());
            chats.sendMessage(new com.penx.messenger.dto.SendMessageRequest(ids.iterator().next(), a.getId(), "concurrency fixture"));
            assertEquals(1, chats.getUserChats(a.getId()).size());
            assertEquals(1, chats.getUserChats(b.getId()).size());
        }
    }
}
