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
    private static final String UPLOAD_DIRECTORY = "target/concurrency-test-uploads/" + UUID.randomUUID();

    @org.springframework.test.context.DynamicPropertySource
    static void uploadDirectory(org.springframework.test.context.DynamicPropertyRegistry registry) {
        registry.add("app.files.upload-directory", () -> UPLOAD_DIRECTORY);
    }
    @Autowired ChatService chats;
    @Autowired UserRepository users;
    @Autowired com.penx.messenger.repository.ChatMemberRepository members;

    @Test void concurrentRetriesCreateOneMessageAndRejectChangedPayload() throws Exception {
        User a = user("retrya"), b = user("retryb");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        String key = UUID.randomUUID().toString();
        var attempts = new ArrayList<Callable<ChatService.SendOutcome>>();
        for (int i = 0; i < 6; i++) attempts.add(() -> {
            var request = new com.penx.messenger.dto.SendMessageRequest(chat, a.getId(), "retry fixture");
            request.setClientRequestId(key);
            return chats.sendMessageOutcome(request);
        });
        var outcomes = concurrently(attempts);
        assertEquals(1, outcomes.stream().filter(ChatService.SendOutcome::created).count());
        assertEquals(1, outcomes.stream().map(outcome -> outcome.message().getId()).distinct().count());
        assertEquals(1, chats.getChatMessages(chat, b.getId()).size());
        var changed = new com.penx.messenger.dto.SendMessageRequest(chat, a.getId(), "different payload");
        changed.setClientRequestId(key);
        assertThrows(com.penx.messenger.exception.BadRequestException.class, () -> chats.sendMessage(changed));
        changed.setText("retry fixture");
        chats.deleteChat(chat, a.getId(), false);
        assertThrows(com.penx.messenger.exception.BadRequestException.class, () -> chats.sendMessage(changed));
        changed.setClientRequestId(UUID.randomUUID().toString());
        assertTrue(chats.sendMessageOutcome(changed).created());
    }

    @Test void slowUploadDoesNotBlockTextMessage() throws Exception {
        uploadRace(false);
    }

    @Test void deletedChatRejectsSlowUploadAndRemovesEncryptedFile() throws Exception {
        uploadRace(true);
    }

    @Autowired org.springframework.core.env.Environment environment;

    private void uploadRace(boolean delete) throws Exception {
        User a = user("uploada"), b = user("uploadb");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var file = new org.springframework.mock.web.MockMultipartFile("file", "fixture.txt", "text/plain", new byte[]{1, 2, 3}) {
            @Override public java.io.InputStream getInputStream() {
                return new java.io.FilterInputStream(new java.io.ByteArrayInputStream(new byte[]{1, 2, 3})) {
                    @Override public int read(byte[] buffer, int offset, int length) throws java.io.IOException {
                        entered.countDown();
                        try {
                            if (!release.await(15, TimeUnit.SECONDS)) throw new IllegalStateException("Upload release timeout");
                        } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IllegalStateException(e); }
                        return super.read(buffer, offset, length);
                    }
                };
            }
        };
        var directory = java.nio.file.Path.of(environment.getProperty("app.files.upload-directory"));
        long before;
        try (var files = java.nio.file.Files.list(directory)) { before = files.count(); }
        try (var executor = Executors.newFixedThreadPool(2)) {
            var upload = executor.submit(() -> chats.uploadAttachment(chat, a.getId(), file));
            try {
                assertTrue(entered.await(10, TimeUnit.SECONDS));
                executor.submit(() -> {
                    if (delete) chats.deleteChat(chat, a.getId(), true);
                    else chats.sendMessage(new com.penx.messenger.dto.SendMessageRequest(chat, b.getId(), "during upload"));
                }).get(5, TimeUnit.SECONDS);
            } finally { release.countDown(); }
            if (delete) {
                assertThrows(ExecutionException.class, () -> upload.get(10, TimeUnit.SECONDS));
                try (var files = java.nio.file.Files.list(directory)) { assertEquals(before, files.count()); }
            } else {
                assertEquals(1, upload.get(10, TimeUnit.SECONDS).getAttachments().size());
                assertEquals(2, chats.getChatMessages(chat, a.getId()).size());
            }
        }
    }

    @Test void concurrentPinsRespectTenChatLimit() throws Exception {
        User owner = user("pins");
        var work = new ArrayList<Callable<Boolean>>();
        for (int i = 0; i < 12; i++) {
            User peer = user("pinpeer");
            long chat = chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(), peer.getPublicId())).getId();
            work.add(() -> {
                try { chats.setPinned(chat, owner.getId(), true); return true; }
                catch (com.penx.messenger.exception.BadRequestException limit) { return false; }
            });
        }
        assertEquals(10, concurrently(work).stream().filter(Boolean::booleanValue).count());
        assertEquals(10, members.findByUserId(owner.getId()).stream().filter(member -> member.getPinnedAt() != null).count());
    }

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
