package com.penx.messenger.controller;

import com.penx.messenger.dto.ChatResponse;
import com.penx.messenger.dto.MessageResponse;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.dto.SendMessageRequest;
import com.penx.messenger.dto.UserChatResponse;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.CurrentUser;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/chats")
public class ChatController {
    private final ChatService chatService;
    private final CurrentUser currentUser;
    private final com.penx.messenger.service.PushNotificationService push;

    public ChatController(ChatService chatService, CurrentUser currentUser,
                          com.penx.messenger.service.PushNotificationService push) {
        this.push = push;
        this.chatService = chatService;
        this.currentUser = currentUser;
    }

    @PostMapping("/private/open")
    public ChatResponse openPrivateChat(@RequestBody OpenPrivateChatRequest request) {
        currentUser.require(request.getCurrentUserId());
        return chatService.openPrivateChat(request);
    }

    @PostMapping("/messages")
    public MessageResponse sendMessage(@RequestBody SendMessageRequest request) {
        if (request.getSenderId() == null)
            throw new com.penx.messenger.exception.BadRequestException("senderId обязателен");
        currentUser.require(request.getSenderId());
        var outcome = chatService.sendMessageOutcome(request);
        MessageResponse result = outcome.message();
        if (outcome.created()) notifySafely(request.getChatId(), request.getSenderId(), result.getSender().getUsername(), request.getText());
        return result;
    }

    @PostMapping(value = "/{chatId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public MessageResponse uploadAttachment(@PathVariable Long chatId,
                                            @RequestParam("senderId") Long senderId,
                                            @RequestParam("file") MultipartFile file) {
        currentUser.require(senderId);
        MessageResponse result = chatService.uploadAttachment(chatId, senderId, file);
        notifySafely(chatId, senderId, result.getSender().getUsername(), "📎 " + (file.getOriginalFilename() == null ? "Вложение" : file.getOriginalFilename()));
        return result;
    }

    @GetMapping("/files/{storedName}")
    public ResponseEntity<Resource> getFile(@PathVariable String storedName,
            @RequestParam(defaultValue = "false") boolean preview) {
        chatService.requireAttachmentAccess(storedName, currentUser.id());
        // MIME type comes from the database, not from the encrypted bytes on disk.
        MediaType contentType;
        Resource resource;
        if (preview) {
            var representation = chatService.loadAttachmentRepresentation(storedName, true);
            contentType = representation.contentType();
            resource = representation.resource();
        } else {
            contentType = MediaType.parseMediaType(chatService.getAttachmentContentType(storedName));
            if (!contentType.isConcrete()) throw new IllegalArgumentException("Attachment content type must be concrete");
            resource = chatService.loadAttachmentAsResource(storedName);
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + storedName + "\"")
                .contentType(contentType)
                .body(resource);
    }

    @GetMapping("/{chatId}/messages")
    public List<MessageResponse> getChatMessages(@PathVariable long chatId) {
        return chatService.getChatMessages(chatId, currentUser.id());
    }

    private void notifySafely(long chatId, long senderId, String name, String text) {
        try { push.notifyChat(chatId, senderId, name, text); }
        catch (RuntimeException failure) {
            org.slf4j.LoggerFactory.getLogger(ChatController.class).warn("Push scheduling failed after message commit");
        }
    }

    @GetMapping("/{chatId}/messages/page")
    public com.penx.messenger.dto.MessagePageResponse getPage(@PathVariable long chatId,
            @RequestParam(required = false) Long before, @RequestParam(required = false) Long after,
            @RequestParam(defaultValue = "50") int limit, @RequestParam(required = false) String category) {
        return chatService.getMessagePage(chatId, currentUser.id(), before, after, limit, category);
    }

    @PostMapping("/{chatId}/read/{messageId}")
    public java.util.Map<String, Boolean> markRead(@PathVariable long chatId, @PathVariable long messageId) {
        chatService.markRead(chatId, currentUser.id(), messageId);
        return java.util.Map.of("ok", true);
    }

    @PutMapping("/{chatId}/pin")
    public java.util.Map<String, Boolean> pin(@PathVariable long chatId,
            @RequestBody java.util.Map<String, Boolean> request) {
        chatService.setPinned(chatId, currentUser.id(), Boolean.TRUE.equals(request.get("pinned")));
        return java.util.Map.of("ok", true);
    }

    @PutMapping("/{chatId}/mute")
    public java.util.Map<String, Boolean> mute(@PathVariable long chatId,
            @RequestBody java.util.Map<String, Boolean> request) {
        boolean muted = Boolean.TRUE.equals(request.get("muted"));
        chatService.setNotificationsMuted(chatId, currentUser.id(), muted);
        return java.util.Map.of("muted", muted);
    }

    @DeleteMapping("/{chatId}")
    public java.util.Map<String, Boolean> deleteChat(@PathVariable long chatId,
            @RequestParam(defaultValue = "false") boolean forEveryone) {
        chatService.deleteChat(chatId, currentUser.id(), forEveryone);
        return java.util.Map.of("ok", true);
    }

    // Отдельный запрос для шапки чата, включая пока пустые диалоги.
    @GetMapping("/{chatId}")
    public UserChatResponse getChat(@PathVariable long chatId, @RequestParam(defaultValue = "false") boolean compact) {
        return compactAvatar(chatService.getChat(chatId, currentUser.id()), compact);
    }

    @GetMapping("/user/{userId}")
    public List<UserChatResponse> getUserChats(@PathVariable long userId, @RequestParam(defaultValue = "false") boolean compact) {
        currentUser.require(userId);
        return chatService.getUserChats(userId).stream().map(chat -> compactAvatar(chat, compact)).toList();
    }

    private UserChatResponse compactAvatar(UserChatResponse chat, boolean compact) {
        var other = chat.getOtherUser();
        if (compact && other != null) other.setAvatarUrl(com.penx.messenger.service.AvatarRepresentation.compact(other.getId(), other.getAvatarUrl()));
        return chat;
    }
}
