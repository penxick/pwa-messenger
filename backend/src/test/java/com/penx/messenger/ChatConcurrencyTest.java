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
