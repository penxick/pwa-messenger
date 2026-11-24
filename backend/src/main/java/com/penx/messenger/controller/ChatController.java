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
    private final com.penx.messenger.service.RoundVideoTrimmer roundVideoTrimmer;

    @org.springframework.beans.factory.annotation.Value("${app.message-actions.enabled:true}")
    private boolean messageActionsEnabled = true;
    private final com.penx.messenger.service.PushNotificationService push;

    public ChatController(ChatService chatService, CurrentUser currentUser,
                          com.penx.messenger.service.PushNotificationService push) {
        this(chatService, currentUser, push, new com.penx.messenger.service.RoundVideoTrimmer());
    }

    @org.springframework.beans.factory.annotation.Autowired
    public ChatController(ChatService chatService, CurrentUser currentUser,
                          com.penx.messenger.service.PushNotificationService push,
                          com.penx.messenger.service.RoundVideoTrimmer roundVideoTrimmer) {
        this.push = push;
        this.chatService = chatService;
        this.currentUser = currentUser;
        this.roundVideoTrimmer = roundVideoTrimmer;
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
        if (request.getReplyToMessageId() != null) requireMessageActions();
        var outcome = chatService.sendMessageOutcome(request);
        MessageResponse result = outcome.message();
        if (outcome.created()) notifySafely(request.getChatId(), request.getSenderId(), result.getSender().getUsername(), request.getText());
        return result;
    }

    @PostMapping(value = "/{chatId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public MessageResponse uploadAttachment(@PathVariable Long chatId,
                                            @RequestParam("senderId") Long senderId,
                                            @RequestParam("file") MultipartFile file,
                                            @RequestParam(required = false) MultipartFile poster,
                                            @RequestParam(required = false) Integer mediaDurationSeconds,
                                            @RequestParam(required = false) Long replyToMessageId,
                                            @RequestParam(required = false) Double trimStart,
                                            @RequestParam(required = false) Double trimEnd) {
        currentUser.require(senderId);
        if (replyToMessageId != null) requireMessageActions();
        if ((trimStart == null) != (trimEnd == null)) throw new com.penx.messenger.exception.BadRequestException("Укажите обе границы обрезки");
        MessageResponse result;
        if (trimStart != null) {
            chatService.requireChatMembership(chatId, senderId);
            try (var trimmed = roundVideoTrimmer.trim(file, trimStart, trimEnd)) {
                int duration = Math.max(1, (int) Math.ceil(trimEnd - trimStart));
                result = chatService.uploadAttachment(chatId, senderId, trimmed.file(), replyToMessageId, trimmed.poster(), duration, file);
            }
        } else result = chatService.uploadAttachment(chatId, senderId, file, replyToMessageId, poster, mediaDurationSeconds);
        notifySafely(chatId, senderId, result.getSender().getUsername(), "📎 " + (file.getOriginalFilename() == null ? "Вложение" : file.getOriginalFilename()));
        return result;
    }

    @GetMapping("/files/{storedName}")
    public ResponseEntity<Resource> getFile(@PathVariable String storedName,
            @RequestParam(defaultValue = "false") boolean preview,
            @RequestParam(defaultValue = "false") boolean poster,
            @RequestParam(defaultValue = "false") boolean compatible,
            @RequestParam(defaultValue = "false") boolean source,
            jakarta.servlet.http.HttpServletRequest request) {
        chatService.requireAttachmentAccess(storedName, currentUser.id());
        if ((compatible || source) && "HEAD".equals(request.getMethod())) return ResponseEntity.status(405).build();
        // MIME type comes from the database, not from the encrypted bytes on disk.
        MediaType contentType;
        Resource resource;
        if (source) {
            contentType = MediaType.APPLICATION_OCTET_STREAM;
            resource = chatService.loadSenderSource(storedName, currentUser.id());
        } else if (compatible && !preview && !poster) {
            var representation = chatService.loadCompatibleMedia(storedName);
            contentType = representation.contentType();
            resource = representation.resource();
        } else if (poster) {
            contentType = MediaType.IMAGE_JPEG;
            resource = chatService.loadAttachmentPoster(storedName);
        } else if (preview) {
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

    @PutMapping("/{chatId}/messages/{messageId}/media-view")
    public java.util.Map<String, Boolean> markMediaViewed(@PathVariable long chatId, @PathVariable long messageId) {
        chatService.markMediaViewed(chatId, currentUser.id(), messageId);
        return java.util.Map.of("ok", true);
    }

    @GetMapping("/{chatId}/media-views")
    public java.util.Map<Long, ChatService.MediaViewStatus> getMediaViews(@PathVariable long chatId,
            @RequestParam List<Long> ids) {
        return chatService.mediaViews(chatId, currentUser.id(), ids);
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

    public record EditMessageRequest(String text, Long version) {}
    public record DeleteMessagesRequest(List<Long> ids, boolean forEveryone) {}
    public record PinMessageRequest(Long messageId) {}
    public record PinMessageResponse(MessageResponse.Quote pinnedMessage) {}
    public record ForwardMessagesRequest(Long destinationChatId, List<Long> ids, String clientRequestId, boolean hideAuthor) {}

    @PatchMapping("/{chatId}/messages/{id}")
    public MessageResponse editMessage(@PathVariable long chatId, @PathVariable long id,
            @RequestBody EditMessageRequest request) {
        requireMessageActions();
        return chatService.editMessage(chatId, currentUser.id(), id, request.text(), request.version());
    }

    @PostMapping("/{chatId}/messages/delete")
    public java.util.Map<String, Boolean> deleteMessages(@PathVariable long chatId, @RequestBody DeleteMessagesRequest request) {
        requireMessageActions();
        chatService.deleteMessages(chatId, currentUser.id(), request.ids(), request.forEveryone());
        return java.util.Map.of("ok", true);
    }

    @PutMapping("/{chatId}/pinned-message")
    public PinMessageResponse pinMessage(@PathVariable long chatId, @RequestBody PinMessageRequest request) {
        requireMessageActions();
        return new PinMessageResponse(chatService.setPinnedMessage(chatId, currentUser.id(), request.messageId()));
    }

    @PostMapping("/{chatId}/messages/forward")
    public List<MessageResponse> forwardMessages(@PathVariable long chatId, @RequestBody ForwardMessagesRequest request) {
        requireMessageActions();
        if (request.destinationChatId() == null) {
            throw new com.penx.messenger.exception.BadRequestException("Укажите чат назначения");
        }
        long actor = currentUser.id();
        var outcome = chatService.forwardMessages(chatId, request.destinationChatId(), actor, request.ids(), request.clientRequestId(), request.hideAuthor());
        if (outcome.created() && !outcome.messages().isEmpty()) {
            var first = outcome.messages().getFirst();
            notifySafely(request.destinationChatId(), actor, first.getSender().getUsername(),
                first.getText() == null ? "Вложение" : first.getText());
        }
        return outcome.messages();
    }

    @GetMapping("/{chatId}/messages/around")
    public com.penx.messenger.dto.MessagePageResponse messagesAround(@PathVariable long chatId,
            @RequestParam long messageId) {
        return chatService.getMessagesAround(chatId, currentUser.id(), messageId);
    }

    private void requireMessageActions() {
        if (!messageActionsEnabled) {
            throw new org.springframework.security.access.AccessDeniedException("Действия с сообщениями отключены");
        }
    }
}
