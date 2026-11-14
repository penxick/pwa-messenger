package com.penx.messenger.service;

// Сервис чатов: открывает личный чат между двумя пользователями, находит существующий или создаёт новый,
// а также отправляет текстовые сообщения и вложения в чат.

import com.penx.messenger.dto.AttachmentResponse;
import com.penx.messenger.dto.ChatResponse;
import com.penx.messenger.dto.MessageResponse;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.dto.SendMessageRequest;
import com.penx.messenger.dto.UserChatResponse;
import com.penx.messenger.dto.UserResponse;
import com.penx.messenger.entity.Attachment;
import com.penx.messenger.entity.Chat;
import com.penx.messenger.entity.ChatMember;
import com.penx.messenger.entity.Message;
import com.penx.messenger.entity.User;
import com.penx.messenger.enums.AttachmentType;
import com.penx.messenger.enums.ChatMemberRole;
import com.penx.messenger.enums.ChatType;
import com.penx.messenger.enums.MessageType;
import com.penx.messenger.exception.BadRequestException;
import com.penx.messenger.exception.UserNotFoundException;
import com.penx.messenger.repository.AttachmentRepository;
import com.penx.messenger.repository.ChatMemberRepository;
import com.penx.messenger.repository.ChatRepository;
import com.penx.messenger.repository.MessageRepository;
import com.penx.messenger.repository.UserRepository;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.ArrayList;
import jakarta.persistence.LockModeType;
import org.springframework.transaction.annotation.Transactional;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class ChatService {

    private final ChatRepository chatRepository;
    private final ChatMemberRepository chatMemberRepository;
    private final UserRepository userRepository;
    private final MessageRepository messageRepository;
    private final AttachmentRepository attachmentRepository;
    private final Path uploadsPath;
    private final FileEncryptionService fileEncryptionService;

    @jakarta.persistence.PersistenceContext
    private jakarta.persistence.EntityManager entityManager;

    public ChatService(ChatRepository chatRepository,
                       ChatMemberRepository chatMemberRepository,
                       UserRepository userRepository,
                       MessageRepository messageRepository,
                       AttachmentRepository attachmentRepository,
                       FileEncryptionService fileEncryptionService,
                       @org.springframework.beans.factory.annotation.Value("${app.files.upload-directory:uploads}") String uploadDirectory) {
        this.chatRepository = chatRepository;
        this.chatMemberRepository = chatMemberRepository;
        this.userRepository = userRepository;
        this.messageRepository = messageRepository;
        this.attachmentRepository = attachmentRepository;
        this.fileEncryptionService = fileEncryptionService;
        this.uploadsPath = Paths.get(uploadDirectory).toAbsolutePath().normalize();

        try {
            Files.createDirectories(this.uploadsPath);
        } catch (Exception e) {
            throw new RuntimeException("Не удалось создать папку uploads", e);
        }
    }

    // Открывает личный чат между текущим пользователем и найденным пользователем по publicId.
    @Transactional
    public ChatResponse openPrivateChat(OpenPrivateChatRequest request) {
        if (request.getCurrentUserId() <= 0) {
            throw new BadRequestException("currentUserId обязателен");
        }

        if (request.getTargetUserPublicId() == null || request.getTargetUserPublicId().isBlank()) {
            throw new BadRequestException("targetUserPublicId обязателен");
        }

        User currentUser = userRepository.findById(request.getCurrentUserId())
                .orElseThrow(() -> new UserNotFoundException("Текущий пользователь не найден"));

        String normalizedPublicId = normalizePublicId(request.getTargetUserPublicId());

        User targetUser = userRepository.findByPublicId(normalizedPublicId)
                .orElseThrow(() -> new UserNotFoundException("Пользователь с таким publicId не найден"));

        long currentUserId = requireUserId(currentUser);
        long targetUserId = requireUserId(targetUser);

        if (currentUserId == targetUserId) {
            throw new BadRequestException("Нельзя открыть личный чат с самим собой");
        }

        // Serialize pair creation without changing the existing schema. Consistent order avoids deadlocks.
        entityManager.lock(currentUserId < targetUserId ? currentUser : targetUser, LockModeType.PESSIMISTIC_WRITE);
        entityManager.lock(currentUserId < targetUserId ? targetUser : currentUser, LockModeType.PESSIMISTIC_WRITE);
        Optional<Chat> existingChat = findExistingPrivateChat(currentUserId, targetUserId);

        Chat chat = existingChat.orElseGet(() -> createPrivateChat(currentUser, targetUser));

        return buildChatResponse(chat);
    }

    // Отправляет текстовое сообщение в чат.
    @Transactional
    public MessageResponse sendMessage(SendMessageRequest request) {
        return sendMessageOutcome(request).message();
    }

    public record SendOutcome(MessageResponse message, boolean created) {}

    @Transactional
    public SendOutcome sendMessageOutcome(SendMessageRequest request) {
        if (request.getChatId() == null) {
            throw new BadRequestException("chatId обязателен");
        }

        if (request.getSenderId() == null) {
            throw new BadRequestException("senderId обязателен");
        }

        if (request.getText() == null || request.getText().isBlank()) {
            throw new BadRequestException("Текст сообщения обязателен");
        }

        String requestId = request.getClientRequestId();
        if (requestId != null) {
            if (!requestId.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
                throw new BadRequestException("Некорректный clientRequestId");
            }
            requestId = requestId.toLowerCase(Locale.ROOT);
        }

        Chat chat = chatRepository.findById(request.getChatId())
                .orElseThrow(() -> new BadRequestException("Чат не найден"));
        entityManager.lock(chat, LockModeType.PESSIMISTIC_WRITE);

        User sender = userRepository.findById(request.getSenderId())
                .orElseThrow(() -> new UserNotFoundException("Отправитель не найден"));

        long chatId = requireChatId(chat);
        long senderId = requireUserId(sender);

        boolean isMember = chatMemberRepository.findByChatId(chatId).stream()
                .anyMatch(member -> requireUserId(member.getUser()) == senderId);

        if (!isMember) {
            throw new BadRequestException("Пользователь не состоит в этом чате");
        }

        if (requestId != null) {
            var previous = messageRepository.findByChatIdAndSenderIdAndClientRequestId(chatId, senderId, requestId);
            if (previous.isPresent()) {
                Message saved = previous.get();
                if (!Objects.equals(saved.getText(), request.getText().trim())) {
                    throw new BadRequestException("clientRequestId уже использован для другого сообщения");
                }
                var membership = chatMemberRepository.findByChatId(chatId).stream()
                    .filter(member -> requireUserId(member.getUser()) == senderId).findFirst().orElseThrow();
                if (membership.getClearedThroughMessageId() != null && saved.getId() <= membership.getClearedThroughMessageId()) {
                    throw new BadRequestException("Это сообщение уже удалено из вашей истории");
                }
                return new SendOutcome(toMessageResponse(saved), false);
            }
        }

        Message message = new Message();
        message.setChat(chat);
        message.setSender(sender);
        message.setType(MessageType.TEXT);
        message.setText(request.getText().trim());
        message.setClientRequestId(requestId);

        message = messageRepository.save(message);

        return new SendOutcome(toMessageResponse(message), true);
    }

    // Загружает вложение и создаёт сообщение с ним.
    @Transactional
    public MessageResponse uploadAttachment(Long chatId, Long senderId, MultipartFile file) {
        if (chatId == null) {
            throw new BadRequestException("chatId обязателен");
        }

        if (senderId == null) {
            throw new BadRequestException("senderId обязателен");
        }

        if (file == null || file.isEmpty()) {
            throw new BadRequestException("Файл обязателен");
        }

        // Check the original size before writing the encrypted file or creating DB records.
        long maxBytes = attachmentSizeLimit(file);
        if (file.getSize() > maxBytes) {
            throw new BadRequestException(
                "Файл слишком большой. Максимум для этого типа: "
                    + (maxBytes / (1024 * 1024)) + " МБ"
            );
        }

        Chat chat = chatRepository.findById(chatId)
                .orElseThrow(() -> new BadRequestException("Чат не найден"));

        User sender = userRepository.findById(senderId)
                .orElseThrow(() -> new UserNotFoundException("Отправитель не найден"));

        long normalizedChatId = requireChatId(chat);
        long normalizedSenderId = requireUserId(sender);

        boolean isMember = chatMemberRepository.findByChatId(normalizedChatId).stream()
                .anyMatch(member -> requireUserId(member.getUser()) == normalizedSenderId);

        if (!isMember) {
            throw new BadRequestException("Пользователь не состоит в этом чате");
        }

        String originalFileName = file.getOriginalFilename();
        if (originalFileName == null || originalFileName.isBlank()) {
            originalFileName = "file";
        }

        String contentType = file.getContentType();
        if (contentType == null || contentType.isBlank()) {
            contentType = "application/octet-stream";
        }

        // Новые вложения всегда записываются зашифрованными. Старые файлы не изменяем.
        String storedName = UUID.randomUUID() + ".enc";
        Path targetPath = uploadsPath.resolve(storedName);

        try {
            fileEncryptionService.encrypt(file.getInputStream(), targetPath);
        } catch (Exception e) {
            throw new RuntimeException("Не удалось зашифровать и сохранить файл", e);
        }

        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
                @Override public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        try { Files.deleteIfExists(targetPath); }
                        catch (IOException e) { org.slf4j.LoggerFactory.getLogger(ChatService.class).warn("Attachment rollback cleanup failed"); }
                    }
                }
            });

        // Lock only after encryption. Refresh detects a chat deleted while the file was being written.
        entityManager.refresh(chat, LockModeType.PESSIMISTIC_WRITE);
        requireChatMembership(normalizedChatId, normalizedSenderId);
        AttachmentType attachmentType = detectAttachmentType(contentType);

        Message message = new Message();
        message.setChat(chat);
        message.setSender(sender);
        message.setType(MessageType.ATTACHMENT);
        message.setText(null);
        message = messageRepository.save(message);

        Attachment attachment = new Attachment();
        attachment.setMessage(message);
        attachment.setFileName(originalFileName);
        attachment.setStoredName(storedName);
        attachment.setFilePath(targetPath.toString());
        attachment.setContentType(contentType);
        attachment.setFileSize(file.getSize());
        attachment.setAttachmentType(attachmentType);
        attachment.setCreatedAt(LocalDateTime.now());

        attachmentRepository.save(attachment);

        return toMessageResponse(message);
    }

    public void requireChatMembership(long chatId, long userId) {
        boolean allowed = chatMemberRepository.findByChatId(chatId).stream()
            .anyMatch(member -> requireUserId(member.getUser()) == userId);
        if (!allowed) throw new org.springframework.security.access.AccessDeniedException("Нет доступа к этому чату");
    }

    public void requireAttachmentAccess(String storedName, long userId) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        long chatId = requireChatId(attachment.getMessage().getChat());
        ChatMember member = chatMemberRepository.findByChatId(chatId).stream()
            .filter(m -> requireUserId(m.getUser()) == userId)
            .findFirst()
            .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к этому чату"));
        if (member.getClearedThroughMessageId() != null &&
                attachment.getMessage().getId() <= member.getClearedThroughMessageId()) {
            throw new org.springframework.security.access.AccessDeniedException("Вложение удалено из вашей истории");
        }
    }

    // Возвращает старые файлы без изменений, а новые - расшифровывает при чтении.
    // Контроллер обязан сначала проверить requireAttachmentAccess(...).
    public Resource loadAttachmentAsResource(String storedName) {
        try {
            Path filePath = uploadsPath.resolve(storedName).normalize();
            if (!filePath.startsWith(uploadsPath) || !filePath.getFileName().toString().equals(storedName)) {
                throw new BadRequestException("Недопустимый путь файла");
            }
            if (!Files.isRegularFile(filePath) || !Files.isReadable(filePath)) {
                throw new BadRequestException("Файл не найден");
            }
            if (storedName.endsWith(".enc")) {
                return new InputStreamResource(fileEncryptionService.openDecrypted(filePath));
            }
            return new UrlResource(filePath.toUri());
        } catch (IOException e) {
            throw new RuntimeException("Ошибка чтения вложения", e);
        }
    }

    public String getAttachmentContentType(String storedName) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
                .orElseThrow(() -> new BadRequestException("Файл не найден"));
        String type = attachment.getContentType();
        return type == null || type.isBlank() ? "application/octet-stream" : type;
    }

    public record AttachmentRepresentation(MediaType contentType, Resource resource) {}

    // The caller must enforce requireAttachmentAccess before either representation is opened.
    public AttachmentRepresentation loadAttachmentRepresentation(String storedName, boolean preview) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        String contentType = attachment.getContentType();
        if (contentType == null || contentType.isBlank()) contentType = "application/octet-stream";
        // Validate response metadata before opening a decrypted stream that HTTP would otherwise never own.
        MediaType parsedContentType = MediaType.parseMediaType(contentType);
        if (!parsedContentType.isConcrete()) throw new IllegalArgumentException("Attachment content type must be concrete");
        if (preview && AttachmentPreview.eligible(attachment.getAttachmentType(), contentType, attachment.getFileSize())) {
            var result = AttachmentPreview.create(storedName, attachment.getFileSize(),
                () -> loadAttachmentAsResource(storedName), contentType);
            if (result != null) return new AttachmentRepresentation(parsedContentType,
                new org.springframework.core.io.ByteArrayResource(result.bytes()));
        }
        return new AttachmentRepresentation(parsedContentType, loadAttachmentAsResource(storedName));
    }

    // Per-user deletion preserves the other participant's messages. New messages make the chat visible again.
    // For everyone: delete the database conversation transactionally, then remove attachment bytes.
    @org.springframework.transaction.annotation.Transactional
    public void deleteChat(long chatId, long userId, boolean forEveryone) {
        Chat lockedChat = entityManager.find(Chat.class, chatId, LockModeType.PESSIMISTIC_WRITE);
        if (lockedChat == null) throw new BadRequestException("Чат не найден");
        List<ChatMember> chatMembers = chatMemberRepository.findByChatId(chatId);
        ChatMember requester = chatMembers.stream()
                .filter(m -> requireUserId(m.getUser()) == userId)
                .findFirst()
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        if (!forEveryone) {
            long newest = messageRepository.findTopByChatIdOrderByIdDesc(chatId).map(Message::getId).orElse(0L);
            requester.setClearedThroughMessageId(newest);
            requester.setPinnedAt(null);
            chatMemberRepository.save(requester);
            return;
        }
        List<Message> history = messageRepository.findByChatIdOrderByCreatedAtAsc(chatId);
        List<String> filenames = new java.util.ArrayList<>();
        for (Message message : history) {
            List<Attachment> files = attachmentRepository.findByMessageId(message.getId());
            for (Attachment file : files) filenames.add(file.getStoredName());
            attachmentRepository.deleteAll(files);
        }
        attachmentRepository.flush();
        messageRepository.deleteAll(history);
        messageRepository.flush();
        chatMemberRepository.deleteAll(chatMembers);
        chatMemberRepository.flush();
        chatRepository.deleteById(chatId);
        // Never delete bytes before the database transaction commits.
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCommit() {
                        for (String filename : filenames) {
                            try {
                                Path path = uploadsPath.resolve(filename).normalize();
                                if (path.startsWith(uploadsPath)) Files.deleteIfExists(path);
                            } catch (IOException ignored) {
                                org.slf4j.LoggerFactory.getLogger(ChatService.class).warn("Не удалось удалить вложение после удаления чата");
                            }
                        }
                    }
                });
    }

    // Возвращает все сообщения чата по chatId.
    public List<MessageResponse> getChatMessages(long chatId) {
        Chat chat = chatRepository.findById(chatId)
                .orElseThrow(() -> new BadRequestException("Чат не найден"));

        long normalizedChatId = requireChatId(chat);
        List<ChatMember> members = chatMemberRepository.findByChatId(normalizedChatId);
        return messageRepository.findByChatIdOrderByCreatedAtAsc(normalizedChatId).stream()
                .map(message -> toMessageResponse(message, members))
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<MessageResponse> getChatMessages(long chatId, long userId) {
        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);
        ChatMember member = members.stream()
                .filter(m -> requireUserId(m.getUser()) == userId)
                .findFirst()
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        long cleared = member.getClearedThroughMessageId() == null ? 0 : member.getClearedThroughMessageId();
        return toMessageResponses(messageRepository.findByChatIdAndIdGreaterThanOrderByIdAsc(chatId, cleared), members);
    }

    private List<MessageResponse> toMessageResponses(List<Message> messages, List<ChatMember> members) {
        if (messages.isEmpty()) return List.of();
        Map<Long, List<Attachment>> attachments = attachmentRepository.findByMessageIdIn(
            messages.stream().map(Message::getId).toList()).stream()
            .collect(Collectors.groupingBy(a -> a.getMessage().getId()));
        return messages.stream().map(m -> toMessageResponse(m, members,
            attachments.getOrDefault(m.getId(), List.of()).stream().map(this::toAttachmentResponse).toList())).toList();
    }

    @Transactional(readOnly = true)
    public com.penx.messenger.dto.MessagePageResponse getMessagePage(long chatId, long userId,
            Long before, Long after, int limit, String category) {
        if (limit < 1 || limit > 100 || (before != null && after != null)) throw new BadRequestException("Некорректная страница");
        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);
        ChatMember mine = members.stream().filter(m -> m.getUser().getId() == userId).findFirst()
            .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        long cleared = mine.getClearedThroughMessageId() == null ? 0 : mine.getClearedThroughMessageId();
        long read = members.stream().filter(m -> m.getUser().getId() != userId)
            .mapToLong(m -> m.getLastReadMessageId() == null ? 0 : m.getLastReadMessageId()).max().orElse(0);
        String filter = switch (category == null ? "" : category) {
            case "" -> "";
            case "links" -> " and (m.text like '%http://%' or m.text like '%https://%')";
            case "media" -> " and exists (select a.id from Attachment a where a.message = m and a.attachmentType in (com.penx.messenger.enums.AttachmentType.IMAGE, com.penx.messenger.enums.AttachmentType.VIDEO))";
            case "files" -> " and exists (select a.id from Attachment a where a.message = m and a.attachmentType = com.penx.messenger.enums.AttachmentType.FILE)";
            case "audio" -> " and exists (select a.id from Attachment a where a.message = m and a.attachmentType = com.penx.messenger.enums.AttachmentType.AUDIO)";
            default -> throw new BadRequestException("Неизвестная категория");
        };
        var query = entityManager.createQuery("select m from Message m join fetch m.sender join fetch m.chat where m.chat.id = :chat and m.id > :cleared"
            + (before == null ? "" : " and m.id < :before") + (after == null ? "" : " and m.id > :after")
            + filter + " order by m.id " + (after == null ? "desc" : "asc"), Message.class)
            .setParameter("chat", chatId).setParameter("cleared", cleared).setMaxResults(limit + 1);
        if (before != null) query.setParameter("before", before);
        if (after != null) query.setParameter("after", after);
        List<Message> rows = new ArrayList<>(query.getResultList());
        boolean more = rows.size() > limit;
        if (more) rows.removeLast();
        if (after == null) java.util.Collections.reverse(rows);
        return new com.penx.messenger.dto.MessagePageResponse(toMessageResponses(rows, members), more,
            rows.isEmpty() ? null : rows.getFirst().getId(), cleared, read);
    }

    // Возвращает список всех чатов пользователя.
    @Transactional(readOnly = true)
    public List<UserChatResponse> getUserChats(long userId) {
        User currentUser = userRepository.findById(userId)
                .orElseThrow(() -> new UserNotFoundException("Пользователь не найден"));

        List<ChatMember> memberships = chatMemberRepository.findByUserId(requireUserId(currentUser));
        if (memberships.isEmpty()) return List.of();
        List<Long> ids = memberships.stream().map(m -> m.getChat().getId()).toList();
        Map<Long, List<ChatMember>> membersByChat = chatMemberRepository.findByChatIdIn(ids).stream()
            .collect(Collectors.groupingBy(m -> m.getChat().getId()));
        Map<Long, Message> latest = messageRepository.findLatestForChats(ids).stream()
            .collect(Collectors.toMap(m -> m.getChat().getId(), m -> m));
        Map<Long, Long> unread = messageRepository.countUnread(userId).stream()
            .collect(Collectors.toMap(MessageRepository.UnreadCount::getChatId, MessageRepository.UnreadCount::getTotal));

        // Oldest pin stays first. Unpinned dialogs are ordered by newest message ID.
        return memberships.stream()
                // Do not expose a conversation to either participant until the first message exists.
                // Also keep the existing per-user "delete only for me" visibility rule.
                .filter(member -> {
                    Message last = latest.get(member.getChat().getId());
                    return last != null && (member.getClearedThroughMessageId() == null || last.getId() > member.getClearedThroughMessageId());
                })
                .map(member -> new java.util.AbstractMap.SimpleEntry<>(
                    member, toUserChatResponse(member.getChat(), userId, membersByChat.get(member.getChat().getId()),
                        latest.get(member.getChat().getId()), unread.getOrDefault(member.getChat().getId(), 0L))))
                .sorted((a, b) -> {
                    LocalDateTime ap = a.getKey().getPinnedAt();
                    LocalDateTime bp = b.getKey().getPinnedAt();
                    if (ap != null && bp == null) return -1;
                    if (ap == null && bp != null) return 1;
                    if (ap != null) return ap.compareTo(bp);
                    long aid = a.getValue().getLastMessageId() == null ? 0 : a.getValue().getLastMessageId();
                    long bid = b.getValue().getLastMessageId() == null ? 0 : b.getValue().getLastMessageId();
                    return Long.compare(bid, aid);
                })
                .map(java.util.Map.Entry::getValue)
                .toList();
    }

    // Возвращаем один чат независимо от наличия сообщений. Доступ только участнику.
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public UserChatResponse getChat(long chatId, long userId) {
        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);
        ChatMember requester = members.stream()
                .filter(member -> requireUserId(member.getUser()) == userId)
                .findFirst()
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException(
                        "Нет доступа к этому чату"));
        return toUserChatResponse(requester.getChat(), userId);
    }

    // Cursor is per recipient, not a global 'message read' switch.
    @org.springframework.transaction.annotation.Transactional
    public void markRead(long chatId, long userId, long messageId) {
        ChatMember member = chatMemberRepository.findLockedMember(chatId, userId)
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new BadRequestException("Сообщение не найдено"));
        if (requireChatId(message.getChat()) != chatId) throw new BadRequestException("Чужое сообщение");
        // Never mark messages beyond the supplied, verified message.
        if (member.getLastReadMessageId() == null || messageId > member.getLastReadMessageId()) {
            member.setLastReadMessageId(messageId);
            chatMemberRepository.save(member);
        }
    }

    @org.springframework.transaction.annotation.Transactional
    public void setPinned(long chatId, long userId, boolean pinned) {
        entityManager.find(User.class, userId, LockModeType.PESSIMISTIC_WRITE);
        ChatMember member = chatMemberRepository.findLockedMember(chatId, userId)
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        if (pinned && member.getPinnedAt() == null) {
            long count = chatMemberRepository.findByUserId(userId).stream()
                    .filter(m -> m.getPinnedAt() != null).count();
            if (count >= 10) throw new BadRequestException("Можно закрепить максимум 10 чатов");
            member.setPinnedAt(LocalDateTime.now());
        } else if (!pinned) {
            member.setPinnedAt(null);
        }
        chatMemberRepository.save(member);
    }

    @org.springframework.transaction.annotation.Transactional
    public void setNotificationsMuted(long chatId, long userId, boolean muted) {
        ChatMember member = chatMemberRepository.findLockedMember(chatId, userId)
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        member.setNotificationsMuted(muted);
        chatMemberRepository.save(member);
    }

    // Ищет уже существующий личный чат между двумя пользователями.
    private Optional<Chat> findExistingPrivateChat(long firstUserId, long secondUserId) {
        return chatMemberRepository.findPrivatePair(firstUserId, secondUserId).stream().findFirst();
    }

    // Создаёт новый личный чат между двумя пользователями.
    private Chat createPrivateChat(User firstUser, User secondUser) {
        Chat chat = new Chat();
        chat.setType(ChatType.PRIVATE);
        chat = chatRepository.save(chat);

        ChatMember firstMember = new ChatMember();
        firstMember.setChat(chat);
        firstMember.setUser(firstUser);
        firstMember.setRole(ChatMemberRole.MEMBER);

        ChatMember secondMember = new ChatMember();
        secondMember.setChat(chat);
        secondMember.setUser(secondUser);
        secondMember.setRole(ChatMemberRole.MEMBER);

        chatMemberRepository.save(firstMember);
        chatMemberRepository.save(secondMember);

        return chat;
    }

    // Собирает DTO ответа по чату.
    private ChatResponse buildChatResponse(Chat chat) {
        long chatId = requireChatId(chat);

        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);

        List<UserResponse> memberResponses = members.stream()
                .map(ChatMember::getUser)
                .map(this::toUserResponse)
                .toList();

        return new ChatResponse(
                chatId,
                chat.getType(),
                chat.getCreatedAt(),
                memberResponses
        );
    }

    // Преобразует сообщение в DTO ответа.
    private MessageResponse toMessageResponse(Message message) {
        return toMessageResponse(message, chatMemberRepository.findByChatId(requireChatId(message.getChat())));
    }

    private MessageResponse toMessageResponse(Message message, List<ChatMember> members) {
        List<AttachmentResponse> attachments = attachmentRepository.findByMessageId(message.getId()).stream()
                .map(this::toAttachmentResponse)
                .toList();
        return toMessageResponse(message, members, attachments);
    }

    private MessageResponse toMessageResponse(Message message, List<ChatMember> members, List<AttachmentResponse> attachments) {
        long chatId = requireChatId(message.getChat());

        MessageResponse response = new MessageResponse(
                message.getId(),
                chatId,
                toMessageSenderResponse(message.getSender()),
                message.getType(),
                message.getText(),
                message.getCreatedAt(),
                attachments
        );
        response.setReadByRecipient(members.stream()
                .filter(m -> requireUserId(m.getUser()) != requireUserId(message.getSender()))
                .anyMatch(m -> m.getLastReadMessageId() != null && m.getLastReadMessageId() >= message.getId()));
        return response;
    }

    private AttachmentResponse toAttachmentResponse(Attachment attachment) {
        var response = new AttachmentResponse(
                attachment.getId(),
                attachment.getFileName(),
                attachment.getStoredName(),
                attachment.getContentType(),
                attachment.getFileSize(),
                attachment.getAttachmentType(),
                "/api/chats/files/" + attachment.getStoredName()
        );
        if (AttachmentPreview.eligible(attachment.getAttachmentType(), attachment.getContentType(), attachment.getFileSize())) {
            response.setPreviewUrl(response.getUrl() + "?preview=true");
        }
        return response;
    }

    // Преобразует чат в DTO для списка чатов пользователя.
    private UserChatResponse toUserChatResponse(Chat chat, long currentUserId) {
        List<ChatMember> members = chatMemberRepository.findByChatId(requireChatId(chat));
        ChatMember mine = members.stream().filter(m -> m.getUser().getId() == currentUserId).findFirst().orElseThrow();
        long readThrough = Math.max(mine.getLastReadMessageId() == null ? 0 : mine.getLastReadMessageId(),
            mine.getClearedThroughMessageId() == null ? 0 : mine.getClearedThroughMessageId());
        long unread = entityManager.createQuery("select count(m) from Message m where m.chat.id = :chat and m.sender.id <> :user and m.id > :cursor", Long.class)
            .setParameter("chat", chat.getId()).setParameter("user", currentUserId).setParameter("cursor", readThrough).getSingleResult();
        return toUserChatResponse(chat, currentUserId, members, messageRepository.findTopByChatIdOrderByIdDesc(chat.getId()).orElse(null), unread);
    }

    private UserChatResponse toUserChatResponse(Chat chat, long currentUserId, List<ChatMember> members, Message last, long unread) {

        User otherUser = members.stream()
                .map(ChatMember::getUser)
                .filter(user -> requireUserId(user) != currentUserId)
                .findFirst()
                .orElse(null);

        UserResponse otherUserResponse = otherUser != null ? toUserResponse(otherUser) : null;

        UserChatResponse result = new UserChatResponse(
                requireChatId(chat), chat.getType(), chat.getCreatedAt(), otherUserResponse);
        ChatMember mine = members.stream().filter(m -> requireUserId(m.getUser()) == currentUserId)
                .findFirst().orElse(null);
        result.setPinned(mine != null && mine.getPinnedAt() != null);
        result.setNotificationsMuted(mine != null && mine.isNotificationsMuted());
        result.setUnreadCount(unread);
        if (last != null) {
            result.setLastMessageId(last.getId());
            result.setLastMessageSenderId(requireUserId(last.getSender()));
            result.setLastMessageAt(last.getCreatedAt());
            result.setLastMessageText(last.getText());
            result.setLastMessageType(last.getType().name());
            result.setLastMessageRead(members.stream()
                .filter(m -> requireUserId(m.getUser()) != requireUserId(last.getSender()))
                .anyMatch(m -> m.getLastReadMessageId() != null && m.getLastReadMessageId() >= last.getId()));
        }
        return result;
    }

    // Преобразует пользователя в безопасный DTO без пароля.
    private UserResponse toUserResponse(User user) {
        return new UserResponse(
                requireUserId(user),
                user.getPublicId(),
                user.getUsername(),
                null,
                user.getCreatedAt(),
                user.getAvatarUrl()
        );
    }

    // Для истории сообщений не дублируем тяжёлую Base64-аватарку в каждом сообщении.
    private UserResponse toMessageSenderResponse(User user) {
        return new UserResponse(
                requireUserId(user),
                user.getPublicId(),
                user.getUsername(),
                null,
                user.getCreatedAt(),
                null
        );
    }

    // Возвращает гарантированно непустой id пользователя.
    private long requireUserId(User user) {
        return Objects.requireNonNull(user.getId(), "User id must not be null");
    }

    // Возвращает гарантированно непустой id чата.
    private long requireChatId(Chat chat) {
        return Objects.requireNonNull(chat.getId(), "Chat id must not be null");
    }

    // Приводит publicId к нормальному виду.
    private String normalizePublicId(String value) {
        return value.trim()
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9_]", "");
    }

    // Match the frontend limits. 90 MiB leaves room below the 100MB multipart cap.
    private long attachmentSizeLimit(MultipartFile file) {
        final long mib = 1024L * 1024L;
        String mime = file.getContentType() == null
                ? "" : file.getContentType().toLowerCase(Locale.ROOT);
        String name = file.getOriginalFilename() == null
                ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);

        if (mime.startsWith("image/") || hasExtension(name,
                ".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".avif", ".bmp")) {
            return 20L * mib;
        }
        if (mime.startsWith("audio/") || hasExtension(name,
                ".mp3", ".wav", ".m4a", ".ogg", ".opus", ".aac", ".flac")) {
            return 25L * mib;
        }
        // WebM without a reliable browser MIME can be audio or video.
        // Keep the voice-message convention used by ChatPage.
        if (name.startsWith("voice-message.") && name.endsWith(".webm")) {
            return 25L * mib;
        }
        if (mime.startsWith("video/") || hasExtension(name,
                ".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v")) {
            return 90L * mib;
        }
        return 90L * mib;
    }

    private boolean hasExtension(String filename, String... extensions) {
        for (String ext : extensions) {
            if (filename.endsWith(ext)) return true;
        }
        return false;
    }

    private AttachmentType detectAttachmentType(String contentType) {
        String lower = contentType.toLowerCase(Locale.ROOT);

        if (lower.startsWith("image/")) {
            return AttachmentType.IMAGE;
        }

        if (lower.startsWith("video/")) {
            return AttachmentType.VIDEO;
        }

        if (lower.startsWith("audio/")) {
            return AttachmentType.AUDIO;
        }

        return AttachmentType.FILE;
    }

    private String extractExtension(String fileName) {
        int dotIndex = fileName.lastIndexOf('.');
        if (dotIndex < 0) {
            return "";
        }
        return fileName.substring(dotIndex);
    }
}
