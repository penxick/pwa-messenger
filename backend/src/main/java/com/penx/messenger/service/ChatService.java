package com.penx.messenger.service;

// Сервис чатов: открывает личный чат между двумя пользователями, находит существующий или создаёт новый,
// а также отправляет текстовые сообщения и вложения в чат.

import com.penx.messenger.dto.AttachmentResponse;
import com.penx.messenger.dto.ChatResponse;
import com.penx.messenger.dto.MessageResponse;
import com.penx.messenger.dto.MessagePageResponse;
import com.penx.messenger.entity.MessageHiddenForUser;
import com.penx.messenger.entity.MessageMediaView;
import com.penx.messenger.entity.MessageForwardRequest;
import com.penx.messenger.exception.MessageConflictException;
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
import com.penx.messenger.exception.AttachmentUnavailableException;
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
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.HashMap;
import java.util.HexFormat;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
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
    private final PrivacyService privacy;
    private final MessageRateLimiter messageRateLimiter = new MessageRateLimiter();
    private final CompatibleMediaTranscoder compatibleMediaTranscoder = new CompatibleMediaTranscoder();

    @jakarta.persistence.PersistenceContext
    private jakarta.persistence.EntityManager entityManager;

    public ChatService(ChatRepository chatRepository,
                       ChatMemberRepository chatMemberRepository,
                       UserRepository userRepository,
                       MessageRepository messageRepository,
                       AttachmentRepository attachmentRepository,
                       FileEncryptionService fileEncryptionService,
                       PrivacyService privacy,
                       @org.springframework.beans.factory.annotation.Value("${app.files.upload-directory:uploads}") String uploadDirectory) {
        this.chatRepository = chatRepository;
        this.chatMemberRepository = chatMemberRepository;
        this.userRepository = userRepository;
        this.messageRepository = messageRepository;
        this.attachmentRepository = attachmentRepository;
        this.fileEncryptionService = fileEncryptionService;
        this.privacy = privacy;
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

        Long requestedTargetId = request.getTargetUserId();
        String requestedPublicId = request.getTargetUserPublicId();
        if (requestedTargetId != null && requestedPublicId != null) {
            throw new BadRequestException("Укажите только один идентификатор собеседника");
        }
        if (requestedTargetId != null && requestedTargetId <= 0) {
            throw new BadRequestException("Некорректный targetUserId");
        }
        if (requestedTargetId == null && (requestedPublicId == null || requestedPublicId.isBlank())) {
            throw new BadRequestException("targetUserPublicId обязателен");
        }

        User currentUser = userRepository.findById(request.getCurrentUserId())
                .orElseThrow(() -> new UserNotFoundException("Текущий пользователь не найден"));

        User targetUser = requestedTargetId == null
                ? userRepository.findByPublicId(normalizePublicId(requestedPublicId))
                    .orElseThrow(() -> new UserNotFoundException("Пользователь с таким publicId не найден"))
                : userRepository.findById(requestedTargetId)
                    .orElseThrow(() -> new UserNotFoundException("Пользователь не найден"));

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

        return buildChatResponse(chat, currentUserId);
    }

    // Отправляет текстовое сообщение в чат.
    @Transactional
    public MessageResponse sendMessage(SendMessageRequest request) {
        return sendMessageOutcome(request).message();
    }

    @Transactional
    public void sendStoryReply(SendMessageRequest request, long storyId) {
        MessageResponse response = sendMessageOutcome(request).message();
        Message message = messageRepository.findById(response.getId()).orElseThrow();
        message.setStoryReplyId(storyId);
        messageRepository.save(message);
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

        var members = chatMemberRepository.findByChatId(chatId);
        ChatMember actor = members.stream().filter(m -> m.getUser().getId() == senderId).findFirst()
            .orElseThrow(() -> new BadRequestException("Пользователь не состоит в этом чате"));
        ChannelService.requirePost(chat, actor);

        if (requestId != null) {
            var previous = messageRepository.findByChatIdAndSenderIdAndClientRequestId(chatId, senderId, requestId);
            if (previous.isPresent()) {
                Message saved = previous.get();
                String originalHash = originalRequestHash(saved);
                if (!Objects.equals(originalHash, sendHash(request.getText().trim(), request.getReplyToMessageId()))) {
                    throw new BadRequestException("clientRequestId уже использован для другого сообщения");
                }
                if (!isVisible(saved, actor, hiddenIds(senderId, List.of(saved.getId())))) {
                    throw new BadRequestException("Это сообщение уже удалено из вашей истории");
                }
                return new SendOutcome(toMessageResponses(List.of(saved), members, actor).getFirst(), false);
            }
        }

        validateReply(request.getReplyToMessageId(), actor);
        messageRateLimiter.acquire(senderId);
        Message message = new Message();
        message.setReplyToMessageId(request.getReplyToMessageId());
        if (requestId != null) {
            message.setOriginalRequestHash(sendHash(request.getText().trim(), request.getReplyToMessageId()));
        }
        message.setChat(chat);
        message.setSender(sender);
        message.setType(MessageType.TEXT);
        message.setText(request.getText().trim());
        message.setClientRequestId(requestId);

        message = messageRepository.save(message);

        return new SendOutcome(toMessageResponses(List.of(message), members, actor).getFirst(), true);
    }

    // Загружает вложение и создаёт сообщение с ним.
    @Transactional
    public MessageResponse uploadAttachment(Long chatId, Long senderId, MultipartFile file) {
        return uploadAttachment(chatId, senderId, file, null);
    }

    @Transactional
    public MessageResponse uploadAttachment(Long chatId, Long senderId, MultipartFile file, Long replyToMessageId) {
        return uploadAttachment(chatId, senderId, file, replyToMessageId, null, null);
    }

    @Transactional
    public MessageResponse uploadAttachment(Long chatId, Long senderId, MultipartFile file, Long replyToMessageId, MultipartFile poster, Integer mediaDurationSeconds) {
        return uploadAttachment(chatId, senderId, file, replyToMessageId, poster, mediaDurationSeconds, null);
    }

    @Transactional
    public MessageResponse uploadAttachment(Long chatId, Long senderId, MultipartFile file, Long replyToMessageId, MultipartFile poster, Integer mediaDurationSeconds, MultipartFile source) {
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

        ChatMember initialMember = chatMemberRepository.findByChatIdAndUserId(normalizedChatId, normalizedSenderId).orElse(null);
        boolean isMember = initialMember != null;

        if (!isMember) {
            throw new BadRequestException("Пользователь не состоит в этом чате");
        }
        ChannelService.requirePost(chat, initialMember);

        String originalFileName = file.getOriginalFilename();
        if (originalFileName == null || originalFileName.isBlank()) {
            originalFileName = "file";
        }

        String contentType = normalizeAttachmentContentType(file.getContentType(), originalFileName);
        boolean roundVideo = isRoundVideo(originalFileName, detectAttachmentType(contentType, originalFileName));
        if (source != null && (!roundVideo || source.isEmpty() || source.getSize() > 90L * 1024 * 1024))
            throw new BadRequestException("Некорректный оригинал видеосообщения");
        boolean voice = originalFileName.toLowerCase(Locale.ROOT).startsWith("voice-message.")
            && detectAttachmentType(contentType, originalFileName) == AttachmentType.AUDIO;
        if (mediaDurationSeconds != null && ((!roundVideo && !voice) || mediaDurationSeconds < 1 || mediaDurationSeconds > 3600)) {
            throw new BadRequestException("Некорректная длительность записи");
        }
        byte[] posterBytes = poster == null || poster.isEmpty() ? null : validatePoster(poster, roundVideo);

        // Новые вложения всегда записываются зашифрованными. Старые файлы не изменяем.
        String storedName = UUID.randomUUID() + ".enc";
        Path targetPath = uploadsPath.resolve(storedName);
        Path posterPath = posterPath(storedName);
        Path sourcePath = sourcePath(storedName);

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
                        removeFile(posterPath);
                        removeFile(sourcePath);
                    }
                }
            });

        if (source != null) {
            try { fileEncryptionService.encrypt(source.getInputStream(), sourcePath); }
            catch (IOException e) { throw new IllegalStateException("Не удалось сохранить оригинал записи", e); }
        }

        if (posterBytes != null) {
            try {
                fileEncryptionService.encrypt(new java.io.ByteArrayInputStream(posterBytes), posterPath);
            } catch (IOException e) {
                throw new IllegalStateException("Не удалось сохранить миниатюру", e);
            }
        }

        // Lock only after encryption. Refresh detects a chat deleted while the file was being written.
        entityManager.refresh(chat, LockModeType.PESSIMISTIC_WRITE);
        var members = chatMemberRepository.findByChatId(normalizedChatId);
        var actor = requireMember(members, normalizedSenderId);
        ChannelService.requirePost(chat, actor);
        validateReply(replyToMessageId, actor);
        AttachmentType attachmentType = detectAttachmentType(contentType, originalFileName);

        Message message = new Message();
        message.setChat(chat);
        message.setSender(sender);
        message.setType(MessageType.ATTACHMENT);
        message.setReplyToMessageId(replyToMessageId);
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
        attachment.setMediaDurationSeconds(mediaDurationSeconds);

        attachmentRepository.save(attachment);

        return toMessageResponses(List.of(message), members, actor).getFirst();
    }

    public void requireChatMembership(long chatId, long userId) {
        boolean allowed = chatMemberRepository.findByChatIdAndUserId(chatId, userId).isPresent();
        if (!allowed) throw new org.springframework.security.access.AccessDeniedException("Нет доступа к этому чату");
    }

    @Transactional(readOnly = true)
    public void requireCanPost(long chatId, long userId) {
        ChatMember member = chatMemberRepository.findByChatIdAndUserId(chatId, userId)
            .orElseThrow(() -> new AccessDeniedException("Нет доступа к этому чату"));
        ChannelService.requirePost(member.getChat(), member);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireAttachmentAccess(String storedName, long userId) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        long chatId = requireChatId(attachment.getMessage().getChat());
        ChatMember member = chatMemberRepository.findByChatIdAndUserId(chatId, userId)
            .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к этому чату"));
        if (!isVisible(attachment.getMessage(), member, hiddenIds(userId, List.of(attachment.getMessage().getId())))) {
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
            throw new AttachmentUnavailableException(e);
        }
    }

    public AttachmentRepresentation loadCompatibleMedia(String storedName) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        boolean video = attachment.getAttachmentType() == AttachmentType.VIDEO;
        if (!video && attachment.getAttachmentType() != AttachmentType.AUDIO)
            throw new BadRequestException("Это вложение не является аудио или видео");
        Resource converted = compatibleMediaTranscoder.convert(() -> loadAttachmentAsResource(storedName), video, attachment.getFileSize());
        return new AttachmentRepresentation(MediaType.parseMediaType(video ? "video/mp4" : "audio/mp4"), converted);
    }

    private Path posterPath(String storedName) {
        return uploadsPath.resolve(storedName + ".poster.enc").normalize();
    }

    private Path sourcePath(String storedName) {
        return uploadsPath.resolve(storedName + ".source.enc").normalize();
    }

    @Transactional(readOnly = true)
    public Resource loadSenderSource(String storedName, long userId) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        if (!java.util.Objects.equals(attachment.getMessage().getSender().getId(), userId))
            throw new org.springframework.security.access.AccessDeniedException("Нет доступа");
        Path path = sourcePath(storedName);
        if (!path.startsWith(uploadsPath) || !Files.isRegularFile(path)) throw new BadRequestException("Оригинал недоступен");
        try { return new InputStreamResource(fileEncryptionService.openDecrypted(path)); }
        catch (IOException e) { throw new AttachmentUnavailableException(e); }
    }

    private static boolean isRoundVideo(String fileName, AttachmentType type) {
        return type == AttachmentType.VIDEO && fileName != null
            && fileName.toLowerCase(Locale.ROOT).startsWith("round-video.");
    }

    private byte[] validatePoster(MultipartFile poster, boolean roundVideo) {
        if (!roundVideo || poster.getSize() > 256 * 1024) throw new BadRequestException("Некорректная миниатюра");
        try {
            byte[] bytes = poster.getBytes();
            try (var input = new javax.imageio.stream.MemoryCacheImageInputStream(new java.io.ByteArrayInputStream(bytes))) {
                var readers = javax.imageio.ImageIO.getImageReaders(input);
                if (!readers.hasNext()) throw new BadRequestException("Некорректная миниатюра");
                var reader = readers.next();
                try {
                    reader.setInput(input, true, true);
                    if (!"JPEG".equalsIgnoreCase(reader.getFormatName()) || reader.getWidth(0) < 1
                            || reader.getHeight(0) < 1 || reader.getWidth(0) > 512 || reader.getHeight(0) > 512
                            || reader.read(0) == null) throw new BadRequestException("Некорректная миниатюра");
                } finally { reader.dispose(); }
            }
            return bytes;
        } catch (IOException e) {
            throw new BadRequestException("Некорректная миниатюра");
        }
    }

    public Resource loadAttachmentPoster(String storedName) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        Path path = posterPath(storedName);
        if (!path.startsWith(uploadsPath) || !isRoundVideo(attachment.getFileName(), attachment.getAttachmentType())
                || !Files.isRegularFile(path)) throw new BadRequestException("Миниатюра не найдена");
        try {
            return new InputStreamResource(fileEncryptionService.openDecrypted(path));
        } catch (IOException e) {
            throw new AttachmentUnavailableException(e);
        }
    }

    public String getAttachmentContentType(String storedName) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
                .orElseThrow(() -> new BadRequestException("Файл не найден"));
        return normalizeAttachmentContentType(attachment.getContentType(), attachment.getFileName());
    }

    public record AttachmentRepresentation(MediaType contentType, Resource resource) {}

    // The caller must enforce requireAttachmentAccess before either representation is opened.
    public AttachmentRepresentation loadAttachmentRepresentation(String storedName, boolean preview) {
        Attachment attachment = attachmentRepository.findByStoredName(storedName)
            .orElseThrow(() -> new BadRequestException("Файл не найден"));
        String contentType = normalizeAttachmentContentType(attachment.getContentType(), attachment.getFileName());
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
        ChatMember requester = chatMemberRepository.findByChatIdAndUserId(chatId, userId)
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        if (forEveryone && lockedChat.getType() != ChatType.PRIVATE && requester.getRole() != com.penx.messenger.enums.ChatMemberRole.OWNER)
            throw new AccessDeniedException("Удалить беседу может только владелец");
        if (!forEveryone) {
            long newest = messageRepository.findTopByChatIdOrderByIdDesc(chatId).map(Message::getId).orElse(0L);
            requester.setClearedThroughMessageId(newest);
            requester.incrementHistoryRevision();
            requester.setPinnedAt(null);
            chatMemberRepository.save(requester);
            return;
        }
        if (lockedChat.getType() != ChatType.PRIVATE) {
            deleteGroupHistoryInBatches(chatId);
            return;
        }
        List<ChatMember> chatMembers = chatMemberRepository.findByChatId(chatId);
        List<Message> history = messageRepository.findByChatIdOrderByCreatedAtAsc(chatId);
        List<String> filenames = new java.util.ArrayList<>();
        for (Message message : history) {
            List<Attachment> files = attachmentRepository.findByMessageId(message.getId());
            for (Attachment file : files) filenames.add(file.getStoredName());
            attachmentRepository.deleteAll(files);
        }
        attachmentRepository.flush();
        entityManager.createQuery("delete from MessageHiddenForUser h where h.messageId in"
                + " (select m.id from Message m where m.chat.id = :chatId)")
            .setParameter("chatId", chatId).executeUpdate();
        entityManager.createQuery("delete from MessageMediaView v where v.messageId in"
                + " (select m.id from Message m where m.chat.id = :chatId)")
            .setParameter("chatId", chatId).executeUpdate();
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
                                removeFile(posterPath(filename));
                                removeFile(sourcePath(filename));
                            } catch (IOException ignored) {
                                org.slf4j.LoggerFactory.getLogger(ChatService.class).warn("Не удалось удалить вложение после удаления чата");
                            }
                        }
                    }
                });
    }

    // Remove group records in bounded queries while holding the chat lock. File
    // deletion remains after commit, so a rolled-back transaction keeps media.
    private void deleteGroupHistoryInBatches(long chatId) {
        List<String> filenames = new ArrayList<>();
        while (true) {
            List<Long> ids = entityManager.createQuery(
                    "select m.id from Message m where m.chat.id = :chatId order by m.id", Long.class)
                .setParameter("chatId", chatId).setMaxResults(256).getResultList();
            if (ids.isEmpty()) break;
            filenames.addAll(entityManager.createQuery(
                    "select a.storedName from Attachment a where a.message.id in :ids", String.class)
                .setParameter("ids", ids).getResultList());
            entityManager.createQuery("delete from MessageHiddenForUser h where h.messageId in :ids")
                .setParameter("ids", ids).executeUpdate();
            entityManager.createQuery("delete from MessageMediaView v where v.messageId in :ids")
                .setParameter("ids", ids).executeUpdate();
            entityManager.createQuery("delete from Attachment a where a.message.id in :ids")
                .setParameter("ids", ids).executeUpdate();
            entityManager.createQuery("delete from Message m where m.id in :ids")
                .setParameter("ids", ids).executeUpdate();
        }
        entityManager.createQuery("delete from ChatMember m where m.chat.id = :chatId")
            .setParameter("chatId", chatId).executeUpdate();
        entityManager.createQuery("delete from Chat c where c.id = :chatId")
            .setParameter("chatId", chatId).executeUpdate();
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
                @Override public void afterCommit() {
                    for (String filename : filenames) {
                        try {
                            Path path = uploadsPath.resolve(filename).normalize();
                            if (path.startsWith(uploadsPath)) Files.deleteIfExists(path);
                            removeFile(posterPath(filename));
                            removeFile(sourcePath(filename));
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

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<MessageResponse> getChatMessages(long chatId, long userId) {
        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);
        ChatMember member = members.stream()
                .filter(m -> requireUserId(m.getUser()) == userId)
                .findFirst()
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        long cleared = member.getClearedThroughMessageId() == null ? 0 : member.getClearedThroughMessageId();
        return toMessageResponses(messageRepository.findVisibleHistory(chatId, cleared, userId), members, member);
    }

    private List<MessageResponse> toMessageResponses(List<Message> messages, List<ChatMember> members, ChatMember viewer) {
        if (messages.isEmpty()) return List.of();
        Map<Long, List<Attachment>> attachments = attachmentRepository.findByMessageIdIn(
            messages.stream().map(Message::getId).toList()).stream()
            .collect(Collectors.groupingBy(a -> a.getMessage().getId()));
        List<Long> mediaIds = attachments.entrySet().stream()
            .filter(entry -> entry.getValue().stream().anyMatch(ChatService::isTrackedMedia))
            .map(Map.Entry::getKey).toList();
        var mediaViews = mediaIds.isEmpty() ? List.<MessageMediaView>of()
            : entityManager.createQuery("select v from MessageMediaView v where v.messageId in :ids", MessageMediaView.class)
                .setParameter("ids", mediaIds).getResultList();
        var viewsByMessage = mediaViews.stream().collect(Collectors.groupingBy(MessageMediaView::getMessageId,
            Collectors.mapping(MessageMediaView::getUserId, Collectors.toSet())));
        Set<Long> replies = messages.stream().map(Message::getReplyToMessageId)
            .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, Message> targets = visibleTargets(viewer, replies);
        var forwardAuthors = messages.stream().map(Message::getForwardedAuthorId).filter(Objects::nonNull).distinct().toList();
        var permittedAuthors = privacy.visibleOwners(viewer.getUser().getId(), forwardAuthors, PrivacyService.FORWARD);
        var channelIds = messages.stream().filter(m -> m.getChat().getType()==ChatType.CHANNEL).map(Message::getId).toList();
        Map<Long,Long> postViews = new HashMap<>(), postComments = new HashMap<>();
        if (!channelIds.isEmpty()) {
            @SuppressWarnings("unchecked") List<Object[]> views = entityManager.createNativeQuery("SELECT post_id,count(*) FROM channel_post_views WHERE post_id IN (:ids) GROUP BY post_id").setParameter("ids",channelIds).getResultList();
            @SuppressWarnings("unchecked") List<Object[]> counts = entityManager.createNativeQuery("SELECT post_id,count(*) FROM channel_comments WHERE post_id IN (:ids) AND deleted_at IS NULL GROUP BY post_id").setParameter("ids",channelIds).getResultList();
            views.forEach(row -> postViews.put(((Number)row[0]).longValue(),((Number)row[1]).longValue()));
            counts.forEach(row -> postComments.put(((Number)row[0]).longValue(),((Number)row[1]).longValue()));
        }
        return messages.stream().map(message -> {
            var response = toMessageResponse(message, members, attachments.getOrDefault(message.getId(), List.of())
                .stream().map(this::toAttachmentResponse).toList());
            response.setOwn(Objects.equals(message.getSender().getId(),viewer.getUser().getId()));
            response.setViewCount(postViews.getOrDefault(message.getId(),0L));
            response.setCommentCount(postComments.getOrDefault(message.getId(),0L));
            var viewedBy = viewsByMessage.getOrDefault(message.getId(), Set.of());
            response.setMediaViewed(viewedBy.contains(viewer.getUser().getId()));
            response.setMediaViewedByRecipient(viewedBy.stream().anyMatch(id -> !id.equals(message.getSender().getId())));
            if (message.getForwardedAuthorId() != null && permittedAuthors.contains(message.getForwardedAuthorId())) {
                response.setForwardedAuthorId(message.getForwardedAuthorId());
            } else if (message.isForwarded()) {
                response.setForwardedAuthorId(null);
                response.setForwardedAuthorName(null);
            }
            Long replyId = message.getReplyToMessageId();
            if (replyId != null) response.setReply(quote(replyId, targets.get(replyId)));
            return response;
        }).toList();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public MessagePageResponse getMessagePage(long chatId, long userId,
            Long before, Long after, int limit, String category) {
        if (limit < 1 || limit > 100 || (before != null && after != null)) throw new BadRequestException("Некорректная страница");
        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);
        ChatMember mine = members.stream().filter(m -> m.getUser().getId() == userId).findFirst()
            .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        long cleared = mine.getClearedThroughMessageId() == null ? 0 : mine.getClearedThroughMessageId();
        String filter = switch (category == null ? "" : category) {
            case "" -> "";
            case "links" -> " and (m.text like '%http://%' or m.text like '%https://%')";
            case "media" -> " and exists (select a.id from Attachment a where a.message = m and a.attachmentType in (com.penx.messenger.enums.AttachmentType.IMAGE, com.penx.messenger.enums.AttachmentType.VIDEO))";
            case "files" -> " and exists (select a.id from Attachment a where a.message = m and a.attachmentType = com.penx.messenger.enums.AttachmentType.FILE)";
            case "audio" -> " and exists (select a.id from Attachment a where a.message = m and a.attachmentType = com.penx.messenger.enums.AttachmentType.AUDIO)";
            default -> throw new BadRequestException("Неизвестная категория");
        };
        var query = entityManager.createQuery("select m from Message m join fetch m.sender join fetch m.chat where m.chat.id = :chat" + MessageRepository.VISIBLE
            + (before == null ? "" : " and m.id < :before") + (after == null ? "" : " and m.id > :after")
            + filter + " order by m.id " + (after == null ? "desc" : "asc"), Message.class)
            .setParameter("chat", chatId).setParameter("cleared", cleared).setParameter("userId", userId).setMaxResults(limit + 1);
        if (before != null) query.setParameter("before", before);
        if (after != null) query.setParameter("after", after);
        List<Message> rows = new ArrayList<>(query.getResultList());
        boolean more = rows.size() > limit;
        if (more) rows.removeLast();
        if (after == null) java.util.Collections.reverse(rows);
        return pageResponse(rows, members, mine, more);
    }

    // Возвращает список всех чатов пользователя.
    @Transactional(readOnly = true)
    public List<UserChatResponse> getUserChats(long userId) {
        User currentUser = userRepository.findById(userId)
                .orElseThrow(() -> new UserNotFoundException("Пользователь не найден"));

        List<ChatMember> memberships = chatMemberRepository.findByUserId(requireUserId(currentUser));
        if (memberships.isEmpty()) return List.of();
        List<Long> ids = memberships.stream().map(m -> m.getChat().getId()).toList();
        List<Long> privateIds = memberships.stream().filter(m -> m.getChat().getType() == ChatType.PRIVATE).map(m -> m.getChat().getId()).toList();
        Map<Long, List<ChatMember>> membersByChat = privateIds.isEmpty() ? new java.util.HashMap<>() : chatMemberRepository.findByChatIdIn(privateIds).stream()
            .collect(Collectors.groupingBy(m -> m.getChat().getId()));
        memberships.stream().filter(m -> m.getChat().getType() != ChatType.PRIVATE).forEach(m -> membersByChat.put(m.getChat().getId(),List.of(m)));
        Map<Long, Message> latest = messageRepository.findLatestVisibleForChats(ids, userId).stream()
            .collect(Collectors.toMap(m -> m.getChat().getId(), m -> m));
        Map<Long, Long> unread = messageRepository.countUnread(userId).stream()
            .collect(Collectors.toMap(MessageRepository.UnreadCount::getChatId, MessageRepository.UnreadCount::getTotal));

        var avatars = avatarVisibility(userId, privateIds.stream().flatMap(id -> membersByChat.getOrDefault(id,List.of()).stream()).toList());
        var attachmentTypes = latestAttachmentTypes(latest.values());
        List<Long> channelIds = memberships.stream().filter(m -> m.getChat().getType()==ChatType.CHANNEL).map(m -> m.getChat().getId()).toList();
        Map<Long,Boolean> channelComments = new HashMap<>();
        if (!channelIds.isEmpty()) {
            @SuppressWarnings("unchecked") List<Object[]> rows = entityManager.createNativeQuery("SELECT chat_id,comments_enabled FROM channels WHERE chat_id IN (:ids)").setParameter("ids",channelIds).getResultList();
            rows.forEach(row -> channelComments.put(((Number)row[0]).longValue(),(Boolean)row[1]));
        }

        // Oldest pin stays first. Unpinned dialogs are ordered by newest message ID.
        return memberships.stream()
                // Do not expose a conversation to either participant until the first message exists.
                // Also keep the existing per-user "delete only for me" visibility rule.
                .filter(member -> {
                    Message last = latest.get(member.getChat().getId());
                    return member.getChat().getType() != ChatType.PRIVATE || (last != null && (member.getClearedThroughMessageId() == null || last.getId() > member.getClearedThroughMessageId()));
                })
                .map(member -> new java.util.AbstractMap.SimpleEntry<>(
                    member, toUserChatResponse(member.getChat(), userId, membersByChat.get(member.getChat().getId()),
                        latest.get(member.getChat().getId()), unread.getOrDefault(member.getChat().getId(), 0L), avatars, attachmentTypes)))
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
                .peek(value -> { if (value.getType()==ChatType.CHANNEL) value.setCommentsEnabled(channelComments.getOrDefault(value.getChatId(),false)); })
                .toList();
    }

    // Возвращаем один чат независимо от наличия сообщений. Доступ только участнику.
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public UserChatResponse getChat(long chatId, long userId) {
        ChatMember requester = chatMemberRepository.findByChatIdAndUserId(chatId,userId)
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException(
                        "Нет доступа к этому чату"));
        UserChatResponse response = toUserChatResponse(requester.getChat(), userId);
        if (requester.getChat().getType()==ChatType.CHANNEL) response.setCommentsEnabled(Boolean.TRUE.equals(entityManager.createNativeQuery("SELECT comments_enabled FROM channels WHERE chat_id=:id").setParameter("id",chatId).getSingleResult()));
        return response;
    }

    // Cursor is per recipient, not a global 'message read' switch.
    @org.springframework.transaction.annotation.Transactional
    public void markRead(long chatId, long userId, long messageId) {
        ChatMember member = chatMemberRepository.findLockedMember(chatId, userId)
                .orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("Нет доступа к чату"));
        requireVisibleTarget(member, messageId);
        // Never mark messages beyond the supplied, verified message.
        if (member.getLastReadMessageId() == null || messageId > member.getLastReadMessageId()) {
            member.setLastReadMessageId(messageId);
            chatMemberRepository.save(member);
        }
    }

    private static boolean isTrackedMedia(Attachment attachment) {
        String name = attachment.getFileName().toLowerCase(Locale.ROOT);
        return isRoundVideo(name, attachment.getAttachmentType())
            || (attachment.getAttachmentType() == AttachmentType.AUDIO && name.startsWith("voice-message."));
    }

    @Transactional
    public void markMediaViewed(long chatId, long userId, long messageId) {
        lockChat(chatId);
        var members = chatMemberRepository.findByChatId(chatId);
        var viewer = requireMember(members, userId);
        Message message = requireVisibleTarget(viewer, messageId);
        if (message.getSender().getId().equals(userId)) throw new AccessDeniedException("Нет доступа");
        if (attachmentRepository.findByMessageId(messageId).stream().noneMatch(ChatService::isTrackedMedia)) {
            throw new BadRequestException("Медиасообщение не найдено");
        }
        var key = new MessageMediaView.Key(messageId, userId);
        if (entityManager.find(MessageMediaView.class, key) == null) {
            entityManager.persist(new MessageMediaView(messageId, userId));
        }
    }

    public record MediaViewStatus(boolean mediaViewed, boolean mediaViewedByRecipient) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Map<Long, MediaViewStatus> mediaViews(long chatId, long userId, List<Long> requestedIds) {
        List<Long> ids = actionIds(requestedIds);
        var viewer = requireMember(chatMemberRepository.findByChatId(chatId), userId);
        var visible = visibleTargets(viewer, ids);
        if (visible.isEmpty()) return Map.of();
        var mediaIds = attachmentRepository.findByMessageIdIn(visible.keySet()).stream()
            .filter(ChatService::isTrackedMedia).map(a -> a.getMessage().getId()).collect(Collectors.toSet());
        if (mediaIds.isEmpty()) return Map.of();
        var rows = entityManager.createQuery("select v from MessageMediaView v where v.messageId in :ids", MessageMediaView.class)
            .setParameter("ids", mediaIds).getResultList();
        var views = rows.stream().collect(Collectors.groupingBy(MessageMediaView::getMessageId,
            Collectors.mapping(MessageMediaView::getUserId, Collectors.toSet())));
        Map<Long, MediaViewStatus> result = new HashMap<>();
        for (long id : mediaIds) {
            var seen = views.getOrDefault(id, Set.of());
            boolean mine = seen.contains(userId);
            boolean recipient = seen.stream().anyMatch(seenUser -> !seenUser.equals(visible.get(id).getSender().getId()));
            result.put(id, new MediaViewStatus(mine, recipient));
        }
        return result;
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
    private ChatResponse buildChatResponse(Chat chat, long viewer) {
        long chatId = requireChatId(chat);

        List<ChatMember> members = chatMemberRepository.findByChatId(chatId);

        Set<Long> avatars = avatarVisibility(viewer, members);
        List<UserResponse> memberResponses = members.stream()
                .map(ChatMember::getUser)
                .map(user -> toUserResponse(user, avatars))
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
        if (message.getChat().getType()==ChatType.CHANNEL) {
            response.getSender().setId(null);
            response.getSender().setUsername(message.getChat().getGroupName());
            response.getSender().setPublicId(null);
            response.getSender().setEmail(null);
            response.getSender().setCreatedAt(null);
            response.getSender().setAvatarUrl(null);
        }
        response.setVersion(message.getEditVersion());
        response.setStoryReplyId(message.getStoryReplyId());
        response.setEditedAt(message.getEditedAt());
        response.setForwarded(message.isForwarded());
        response.setForwardedAuthorName(message.getForwardedAuthorName());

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
                normalizeAttachmentContentType(attachment.getContentType(), attachment.getFileName()),
                attachment.getFileSize(),
                attachment.getAttachmentType(),
                "/api/chats/files/" + attachment.getStoredName()
        );
        response.setMediaDurationSeconds(attachment.getMediaDurationSeconds());
        if (AttachmentPreview.eligible(attachment.getAttachmentType(), response.getContentType(), attachment.getFileSize())) {
            response.setPreviewUrl(response.getUrl() + "?preview=true");
        }
        if (isRoundVideo(attachment.getFileName(), attachment.getAttachmentType())
                && Files.isRegularFile(posterPath(attachment.getStoredName()))) {
            response.setPosterUrl(response.getUrl() + "?poster=true");
        }
        return response;
    }

    // Преобразует чат в DTO для списка чатов пользователя.
    private UserChatResponse toUserChatResponse(Chat chat, long currentUserId) {
        List<ChatMember> members = chat.getType() != ChatType.PRIVATE ? chatMemberRepository.findByChatIdAndUserId(requireChatId(chat),currentUserId).stream().toList() : chatMemberRepository.findByChatId(requireChatId(chat));
        ChatMember mine = members.stream().filter(m -> m.getUser().getId() == currentUserId).findFirst().orElseThrow();
        long readThrough = Math.max(Objects.requireNonNullElse(mine.getLastReadMessageId(), 0L), clearedThrough(mine));
        long unread = entityManager.createQuery("select count(m) from Message m where m.chat.id = :chat"
                + " and m.sender.id <> :userId" + MessageRepository.VISIBLE, Long.class)
            .setParameter("chat", chat.getId()).setParameter("userId", currentUserId)
            .setParameter("cleared", readThrough).getSingleResult();
        var latest = messageRepository.findLatestVisibleForChats(List.of(chat.getId()), currentUserId);
        return toUserChatResponse(chat, currentUserId, members, latest.stream().findFirst().orElse(null), unread,
            chat.getType() != ChatType.PRIVATE ? Set.of() : avatarVisibility(currentUserId, members), latestAttachmentTypes(latest));
    }

    private UserChatResponse toUserChatResponse(Chat chat, long currentUserId, List<ChatMember> members, Message last, long unread,
            Set<Long> avatars, Map<Long, AttachmentType> attachmentTypes) {

        User otherUser = members.stream()
                .map(ChatMember::getUser)
                .filter(user -> requireUserId(user) != currentUserId)
                .findFirst()
                .orElse(null);

        UserResponse otherUserResponse = otherUser != null ? toUserResponse(otherUser, avatars) : null;

        UserChatResponse result = new UserChatResponse(
                requireChatId(chat), chat.getType(), chat.getCreatedAt(), otherUserResponse);
        ChatMember mine = members.stream().filter(m -> requireUserId(m.getUser()) == currentUserId)
                .findFirst().orElse(null);
        if (chat.getType() != ChatType.PRIVATE) {
            result.setOtherUser(null);
            result.setGroupName(chat.getGroupName());
            result.setGroupAvatarUrl(chat.getType()==ChatType.CHANNEL ? ChannelService.avatarUrl(chat) : GroupService.avatarUrl(chat));
            result.setMyRole(mine == null ? null : mine.getRole().name());
            result.setMyPermissions(mine == null ? null : GroupService.permissions(mine));
        }
        result.setHistoryRevision(mine == null ? 0 : mine.getHistoryRevision());
        result.setPinned(mine != null && mine.getPinnedAt() != null);
        result.setNotificationsMuted(mine != null && mine.isNotificationsMuted());
        result.setUnreadCount(unread);
        if (last != null) {
            result.setLastMessageId(last.getId());
            if (chat.getType() != ChatType.CHANNEL) result.setLastMessageSenderId(requireUserId(last.getSender()));
            result.setLastMessageAt(last.getCreatedAt());
            result.setLastMessageText(last.getText());
            result.setLastMessageType(last.getType().name());
            result.setLastAttachmentType(attachmentTypes.get(last.getId()));
            result.setLastMessageRead(members.stream()
                .filter(m -> requireUserId(m.getUser()) != requireUserId(last.getSender()))
                .anyMatch(m -> m.getLastReadMessageId() != null && m.getLastReadMessageId() >= last.getId()));
        }
        return result;
    }

    // Преобразует пользователя в безопасный DTO без пароля.
    private UserResponse toUserResponse(User user, Set<Long> avatars) {
        return new UserResponse(
                requireUserId(user),
                user.getPublicId(),
                user.getUsername(),
                null,
                user.getCreatedAt(),
                avatars.contains(user.getId()) ? user.getAvatarUrl() : null
        );
    }

    private Set<Long> avatarVisibility(long viewer, List<ChatMember> members) {
        return privacy.visibleOwners(viewer, members.stream().map(m -> m.getUser().getId()).distinct().toList(),
            PrivacyService.AVATAR);
    }

    private Map<Long, AttachmentType> latestAttachmentTypes(Collection<Message> messages) {
        var ids = messages.stream().filter(m -> m.getType() == MessageType.ATTACHMENT).map(Message::getId).toList();
        if (ids.isEmpty()) return Map.of();
        Map<Long, AttachmentType> types = new HashMap<>();
        attachmentRepository.findByMessageIdIn(ids).stream().sorted(Comparator.comparing(Attachment::getId))
            .forEach(file -> types.putIfAbsent(file.getMessage().getId(), file.getAttachmentType()));
        return types;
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

    private AttachmentType detectAttachmentType(String contentType, String fileName) {
        String inferred = inferAttachmentContentType(fileName);
        if (fileName != null && fileName.toLowerCase(Locale.ROOT).startsWith("round-video.")
                && inferred.startsWith("video/")) {
            return AttachmentType.VIDEO;
        }
        if ((contentType == null || "application/octet-stream".equalsIgnoreCase(contentType))
                && inferred.startsWith("video/")) {
            return AttachmentType.VIDEO;
        }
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

    /**
     * Multipart MediaRecorder MIME values may contain an unquoted codec list (for example
     * "video/webm;codecs=vp8,opus"), which Spring's response header parser rejects. Store and
     * expose a concrete base type for video while preserving valid parameters on other media.
     * Legacy malformed values are normalized at read time as well, so one old row cannot make
     * a protected attachment response fail before the browser can offer a download fallback.
     */
    private String normalizeAttachmentContentType(String contentType, String fileName) {
        String candidate = contentType == null ? "" : contentType.trim();
        String inferredType = inferAttachmentContentType(fileName);
        if (fileName != null && fileName.toLowerCase(Locale.ROOT).startsWith("round-video.")
                && inferredType.startsWith("video/")) {
            return inferredType;
        }
        if (!candidate.isEmpty()) {
            try {
                MediaType parsed = MediaType.parseMediaType(candidate);
                if (parsed.isConcrete()) {
                    if ("video".equalsIgnoreCase(parsed.getType())) {
                        return parsed.getType().toLowerCase(Locale.ROOT) + "/" + parsed.getSubtype().toLowerCase(Locale.ROOT);
                    }
                    if ("application".equalsIgnoreCase(parsed.getType())
                            && "octet-stream".equalsIgnoreCase(parsed.getSubtype())
                            && !"application/octet-stream".equals(inferredType)) {
                        return inferredType;
                    }
                    return parsed.toString();
                }
            } catch (org.springframework.http.InvalidMediaTypeException ignored) {
                // Retry the valid base media type below; malformed codec parameters are not
                // needed to select an inline video renderer or decode the protected bytes.
            }

            int parameterStart = candidate.indexOf(';');
            if (parameterStart > 0) {
                String base = candidate.substring(0, parameterStart).trim();
                try {
                    MediaType parsedBase = MediaType.parseMediaType(base);
                    if (parsedBase.isConcrete()) {
                        return parsedBase.getType().toLowerCase(Locale.ROOT) + "/"
                            + parsedBase.getSubtype().toLowerCase(Locale.ROOT);
                    }
                } catch (org.springframework.http.InvalidMediaTypeException ignored) {
                    // Fall back to a known extension or an opaque download.
                }
            }
        }
        return inferredType;
    }

    private String inferAttachmentContentType(String fileName) {
        String lowerName = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        String extension = extractExtension(lowerName);
        return switch (extension) {
            case ".jpg", ".jpeg" -> "image/jpeg";
            case ".png" -> "image/png";
            case ".gif" -> "image/gif";
            case ".webp" -> "image/webp";
            case ".heic" -> "image/heic";
            case ".heif" -> "image/heif";
            case ".mp4" -> "video/mp4";
            case ".mov" -> "video/quicktime";
            case ".m4v" -> "video/x-m4v";
            case ".webm" -> "video/webm";
            case ".mkv" -> "video/x-matroska";
            case ".avi" -> "video/x-msvideo";
            case ".3gp" -> "video/3gpp";
            case ".mp3" -> "audio/mpeg";
            case ".m4a" -> "audio/mp4";
            case ".ogg", ".opus" -> "audio/ogg";
            case ".wav" -> "audio/wav";
            default -> "application/octet-stream";
        };
    }

    private String extractExtension(String fileName) {
        int dotIndex = fileName.lastIndexOf('.');
        if (dotIndex < 0) {
            return "";
        }
        return fileName.substring(dotIndex);
    }

    private static long clearedThrough(ChatMember member) {
        return Objects.requireNonNullElse(member.getClearedThroughMessageId(), 0L);
    }

    private Chat lockChat(long id) {
        Chat chat = entityManager.find(Chat.class, id, LockModeType.PESSIMISTIC_WRITE);
        if (chat == null) throw new AccessDeniedException("Нет доступа к чату");
        return chat;
    }

    private static ChatMember requireMember(List<ChatMember> members, long userId) {
        return members.stream().filter(m -> m.getUser().getId() == userId).findFirst()
            .orElseThrow(() -> new AccessDeniedException("Нет доступа к чату"));
    }

    private Set<Long> hiddenIds(long userId, Collection<Long> ids) {
        return Set.copyOf(entityManager.createQuery("select h.messageId from MessageHiddenForUser h"
                + " where h.userId = :userId and h.messageId in :ids", Long.class)
            .setParameter("userId", userId).setParameter("ids", ids).getResultList());
    }

    private static boolean isVisible(Message message, ChatMember viewer, Set<Long> hidden) {
        return message.getDeletedAt() == null && message.getId() > clearedThrough(viewer)
            && !hidden.contains(message.getId());
    }

    private Map<Long, Message> visibleTargets(ChatMember viewer, Collection<Long> ids) {
        if (ids.isEmpty()) return Map.of();
        return entityManager.createQuery("select m from Message m where m.chat.id = :chat"
                + " and m.id in :ids" + MessageRepository.VISIBLE, Message.class)
            .setParameter("chat", viewer.getChat().getId()).setParameter("ids", ids)
            .setParameter("userId", viewer.getUser().getId()).setParameter("cleared", clearedThrough(viewer))
            .getResultList().stream().collect(Collectors.toMap(Message::getId, m -> m));
    }

    private Message requireVisibleTarget(ChatMember viewer, long id) {
        Message message = visibleTargets(viewer, List.of(id)).get(id);
        if (message == null) throw new BadRequestException("Сообщение недоступно");
        return message;
    }

    private void validateReply(Long replyId, ChatMember actor) {
        if (replyId != null) requireVisibleTarget(actor, replyId);
    }

    private MessageResponse.Quote quote(long id, Message message) {
        if (message == null) return new MessageResponse.Quote(id, null, true);
        String text = Objects.requireNonNullElse(message.getText(), "Вложение");
        int end = text.offsetByCodePoints(0, Math.min(160, text.codePointCount(0, text.length())));
        return new MessageResponse.Quote(id, text.substring(0, end), false);
    }

    private MessagePageResponse pageResponse(List<Message> rows, List<ChatMember> members, ChatMember viewer, boolean more) {
        Long pinnedId = viewer.getChat().getPinnedMessageId();
        Message pinned = pinnedId == null ? null : visibleTargets(viewer, List.of(pinnedId)).get(pinnedId);
        long read = members.stream().filter(m -> !m.getUser().getId().equals(viewer.getUser().getId()))
            .mapToLong(m -> Objects.requireNonNullElse(m.getLastReadMessageId(), 0L)).max().orElse(0L);
        return new MessagePageResponse(toMessageResponses(rows, members, viewer), more,
            rows.isEmpty() ? null : rows.getFirst().getId(), clearedThrough(viewer), read,
            viewer.getHistoryRevision(), pinned == null ? null : quote(pinnedId, pinned));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public MessagePageResponse getMessagesAround(long chatId, long userId, long messageId) {
        var members = chatMemberRepository.findByChatId(chatId);
        var viewer = requireMember(members, userId);
        Message target = requireVisibleTarget(viewer, messageId);
        var rows = new ArrayList<>(aroundSide(viewer, messageId, true, 26));
        boolean more = rows.size() == 26;
        if (more) rows.removeLast();
        java.util.Collections.reverse(rows);
        rows.add(target);
        rows.addAll(aroundSide(viewer, messageId, false, 24));
        return pageResponse(rows, members, viewer, more);
    }

    private List<Message> aroundSide(ChatMember viewer, long anchor, boolean before, int limit) {
        return entityManager.createQuery("select m from Message m join fetch m.sender join fetch m.chat"
                + " where m.chat.id = :chat" + MessageRepository.VISIBLE
                + (before ? " and m.id < :anchor order by m.id desc" : " and m.id > :anchor order by m.id"), Message.class)
            .setParameter("chat", viewer.getChat().getId()).setParameter("anchor", anchor)
            .setParameter("cleared", clearedThrough(viewer)).setParameter("userId", viewer.getUser().getId())
            .setMaxResults(limit).getResultList();
    }

    private static String hash(String input) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String sendHash(String text, Long replyId) {
        return hash(replyId + "|" + text);
    }

    private static String originalRequestHash(Message message) {
        return message.getOriginalRequestHash() == null
            ? sendHash(message.getText(), message.getReplyToMessageId()) : message.getOriginalRequestHash();
    }

    private static void preserveSendHash(Message message) {
        if (message.getClientRequestId() != null && message.getOriginalRequestHash() == null) {
            message.setOriginalRequestHash(originalRequestHash(message));
        }
    }

    @Transactional
    public MessageResponse editMessage(long chatId, long userId, long id, String text, Long version) {
        if (text == null || text.isBlank() || version == null || version < 0) {
            throw new BadRequestException("Укажите текст и версию сообщения");
        }
        Chat chat = lockChat(chatId);
        var members = chatMemberRepository.findByChatId(chatId);
        var actor = requireMember(members, userId);
        var message = requireVisibleTarget(actor, id);
        boolean channelModerator = chat.getType()==ChatType.CHANNEL && ChannelService.permissions(actor).canDeleteMessages();
        if ((message.getSender().getId() != userId && !channelModerator) || (chat.getType()==ChatType.CHANNEL && !ChannelService.permissions(actor).canPost() && !channelModerator) || message.getType() != MessageType.TEXT) {
            throw new AccessDeniedException("Нельзя изменить это сообщение");
        }
        String updatedText = text.trim();
        if (!updatedText.equals(message.getText())) {
            if (version != message.getEditVersion()) throw new MessageConflictException("Сообщение уже изменено");
            preserveSendHash(message);
            message.setText(updatedText);
            message.setEditedAt(LocalDateTime.now());
            message.incrementEditVersion();
            members.forEach(ChatMember::incrementHistoryRevision);
        }
        return toMessageResponses(List.of(message), members, actor).getFirst();
    }

    private static List<Long> actionIds(List<Long> ids) {
        if (ids == null || ids.isEmpty() || ids.size() > 100 || ids.stream().anyMatch(id -> id == null || id <= 0)) {
            throw new BadRequestException("Некорректный список сообщений");
        }
        return List.copyOf(new LinkedHashSet<>(ids));
    }

    @Transactional
    public void deleteMessages(long chatId, long userId, List<Long> requestedIds, boolean forEveryone) {
        List<Long> ids = actionIds(requestedIds);
        Chat chat = lockChat(chatId);
        var members = chatMemberRepository.findByChatId(chatId);
        var actor = requireMember(members, userId);
        Set<Long> hidden = hiddenIds(userId, ids);
        var messages = messageRepository.findActionMessages(chatId, ids);
        if (messages.size() != ids.size()) throw new BadRequestException("Сообщение недоступно");
        for (Message message : messages) {
            if (forEveryone && chat.getType()==ChatType.CHANNEL && !ChannelService.permissions(actor).canDeleteMessages()) throw new AccessDeniedException("Нельзя удалить публикацию");
            if (forEveryone && chat.getType() == ChatType.GROUP && message.getSender().getId() != userId && actor.getRole() != com.penx.messenger.enums.ChatMemberRole.OWNER && !(actor.getRole() == com.penx.messenger.enums.ChatMemberRole.ADMIN && actor.isCanDeleteMessages())) {
                throw new AccessDeniedException("Нельзя удалить это сообщение для всех");
            }
            if (message.getDeletedAt() != null) continue;
            if (message.getId() <= clearedThrough(actor) || (forEveryone && hidden.contains(message.getId()))) {
                throw new BadRequestException("Сообщение недоступно");
            }
        }
        var changed = messages.stream().filter(m -> m.getDeletedAt() == null
            && (forEveryone || !hidden.contains(m.getId()))).toList();
        if (changed.isEmpty()) return;
        if (!forEveryone) {
            changed.forEach(m -> entityManager.persist(new MessageHiddenForUser(m.getId(), userId)));
            actor.incrementHistoryRevision();
            return;
        }
        var deletedIds = changed.stream().map(Message::getId).toList();
        if (chat.getPinnedMessageId() != null && deletedIds.contains(chat.getPinnedMessageId())) chat.setPinnedMessageId(null);
        var files = attachmentRepository.findByMessageIdIn(deletedIds);
        attachmentRepository.deleteAll(files);
        entityManager.createQuery("delete from MessageMediaView v where v.messageId in :ids")
            .setParameter("ids", deletedIds).executeUpdate();
        deleteFilesAfterCommit(files.stream().map(Attachment::getStoredName).toList());
        LocalDateTime now = LocalDateTime.now();
        changed.forEach(message -> {
            preserveSendHash(message);
            message.setText(null);
            message.setReplyToMessageId(null);
            message.setForwardedAuthorName(null);
            message.setForwardedAuthorId(null);
            message.setDeletedAt(now);
        });
        members.forEach(ChatMember::incrementHistoryRevision);
    }

    @Transactional
    public MessageResponse.Quote setPinnedMessage(long chatId, long userId, Long messageId) {
        Chat chat = lockChat(chatId);
        var members = chatMemberRepository.findByChatId(chatId);
        var actor = requireMember(members, userId);
        if (chat.getType() != ChatType.PRIVATE && actor.getRole() != com.penx.messenger.enums.ChatMemberRole.OWNER && !(actor.getRole() == com.penx.messenger.enums.ChatMemberRole.ADMIN && actor.isCanPinMessages()))
            throw new AccessDeniedException("Закреплять сообщения может администратор");
        Message message = messageId == null ? null : requireVisibleTarget(actor, messageId);
        if (!Objects.equals(chat.getPinnedMessageId(), messageId)) {
            chat.setPinnedMessageId(messageId);
            members.forEach(ChatMember::incrementHistoryRevision);
        }
        return message == null ? null : quote(messageId, message);
    }

    private void deleteFilesAfterCommit(List<String> filenames) {
        if (filenames.isEmpty()) return;
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {
                filenames.forEach(filename -> {
                    removeFile(uploadsPath.resolve(filename).normalize());
                    removeFile(posterPath(filename));
                    removeFile(sourcePath(filename));
                });
            }
        });
    }

    private void removeFile(Path path) {
        try {
            if (path.startsWith(uploadsPath)) Files.deleteIfExists(path);
        } catch (IOException ignored) {
            org.slf4j.LoggerFactory.getLogger(ChatService.class).warn("Не удалось удалить вложение");
        }
    }

    public record ForwardOutcome(List<MessageResponse> messages, boolean created) {}

    @Transactional
    public ForwardOutcome forwardMessages(long sourceId, long destinationId, long userId,
            List<Long> requestedIds, String requestId) {
        return forwardMessages(sourceId, destinationId, userId, requestedIds, requestId, false);
    }

    @Transactional
    public ForwardOutcome forwardMessages(long sourceId, long destinationId, long userId,
            List<Long> requestedIds, String requestId, boolean hideAuthor) {
        List<Long> ids = actionIds(requestedIds);
        if (requestId == null || !requestId.matches("(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) {
            throw new BadRequestException("Некорректный clientRequestId");
        }
        String key = requestId.toLowerCase(Locale.ROOT);
        String requestIdentity = sourceId + "|" + destinationId + "|" + ids;
        // Preserve request identities recorded before the attribution option was introduced.
        String requestHash = hash(hideAuthor ? requestIdentity + "|hideAuthor" : requestIdentity);
        User sender = entityManager.find(User.class, userId, LockModeType.PESSIMISTIC_WRITE);
        if (sender == null) throw new AccessDeniedException("Нет доступа к чату");

        Chat first = lockChat(Math.min(sourceId, destinationId));
        Chat second = sourceId == destinationId ? first : lockChat(Math.max(sourceId, destinationId));
        Chat destination = first.getId() == destinationId ? first : second;
        var sourceMembers = chatMemberRepository.findByChatId(sourceId);
        var destinationMembers = sourceId == destinationId ? sourceMembers : chatMemberRepository.findByChatId(destinationId);
        var sourceViewer = requireMember(sourceMembers, userId);
        var destinationViewer = requireMember(destinationMembers, userId);
        ChannelService.requirePost(destination, destinationViewer);

        var replay = entityManager.createQuery("select r from MessageForwardRequest r where r.senderId = :sender"
                + " and r.requestId = :requestId", MessageForwardRequest.class)
            .setParameter("sender", userId).setParameter("requestId", key).getResultList().stream().findFirst();
        if (replay.isPresent()) {
            var previous = replay.get();
            if (!requestHash.equals(previous.getRequestHash())) {
                throw new MessageConflictException("clientRequestId уже использован для другой пересылки");
            }
            var resultIds = java.util.Arrays.stream(previous.getResultIds().split(",")).map(Long::valueOf).toList();
            var visible = visibleTargets(destinationViewer, resultIds);
            var result = resultIds.stream().map(visible::get).filter(Objects::nonNull).toList();
            return new ForwardOutcome(toMessageResponses(result, destinationMembers, destinationViewer), false);
        }

        Map<Long, Message> source = visibleTargets(sourceViewer, ids);
        if (source.size() != ids.size()) throw new BadRequestException("Сообщение недоступно");
        var files = attachmentRepository.findByMessageIdIn(ids);
        if (files.stream().mapToLong(Attachment::getFileSize).sum() > 100L * 1024 * 1024) {
            throw new BadRequestException("Слишком большой объём вложений");
        }
        var filesByMessage = files.stream().collect(Collectors.groupingBy(file -> file.getMessage().getId()));
        List<Path> staged = new ArrayList<>();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) staged.forEach(ChatService.this::removeFile);
            }
        });
        var authors = source.values().stream().map(message -> message.isForwarded()
            ? message.getForwardedAuthorId() : message.getSender().getId()).filter(Objects::nonNull).distinct().toList();
        var permittedAuthors = hideAuthor ? Set.<Long>of() : privacy.visibleOwners(userId, authors, PrivacyService.FORWARD);
        List<Message> copies = new ArrayList<>();
        for (long id : ids) {
            Message original = source.get(id);
            Message copy = new Message();
            copy.setChat(destination);
            copy.setSender(sender);
            copy.setType(original.getType());
            copy.setText(original.getText());
            copy.setForwarded();
            if (!hideAuthor && original.getChat().getType() != ChatType.CHANNEL) {
                // Carry attribution only when the forwarder can currently see the original author.
                // A hidden or legacy unattributed forward must never regain a name on another hop.
                Long author = original.isForwarded() ? original.getForwardedAuthorId() : original.getSender().getId();
                if (author != null && permittedAuthors.contains(author)) {
                    copy.setForwardedAuthorId(author);
                    copy.setForwardedAuthorName(original.isForwarded()
                        ? original.getForwardedAuthorName() : original.getSender().getUsername());
                }
            }
            copies.add(messageRepository.save(copy));
            for (Attachment file : filesByMessage.getOrDefault(id, List.of())) {
                copyForwardedAttachment(file, copy, staged);
            }
        }
        String resultIds = copies.stream().map(m -> m.getId().toString()).collect(Collectors.joining(","));
        entityManager.persist(new MessageForwardRequest(userId, key, requestHash, resultIds));
        return new ForwardOutcome(toMessageResponses(copies, destinationMembers, destinationViewer), true);
    }

    private void copyForwardedAttachment(Attachment original, Message copy, List<Path> staged) {
        String storedName = UUID.randomUUID() + ".enc";
        Path path = uploadsPath.resolve(storedName);
        staged.add(path);
        try (var plain = loadAttachmentAsResource(original.getStoredName()).getInputStream()) {
            fileEncryptionService.encrypt(plain, path);
            Path sourcePoster = posterPath(original.getStoredName());
            if (Files.isRegularFile(sourcePoster)) {
                Path destinationPoster = posterPath(storedName);
                staged.add(destinationPoster);
                try (var poster = fileEncryptionService.openDecrypted(sourcePoster)) {
                    fileEncryptionService.encrypt(poster, destinationPoster);
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("Не удалось переслать вложение", e);
        }
        Attachment forwarded = new Attachment();
        forwarded.setMessage(copy);
        forwarded.setFileName(original.getFileName());
        forwarded.setStoredName(storedName);
        forwarded.setFilePath(path.toString());
        forwarded.setContentType(original.getContentType());
        forwarded.setFileSize(original.getFileSize());
        forwarded.setAttachmentType(original.getAttachmentType());
        forwarded.setCreatedAt(LocalDateTime.now());
        forwarded.setMediaDurationSeconds(original.getMediaDurationSeconds());
        attachmentRepository.save(forwarded);
    }
}
