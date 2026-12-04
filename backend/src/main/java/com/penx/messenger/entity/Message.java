package com.penx.messenger.entity;

// Сущность сообщения: хранит текстовое сообщение или сообщение с вложением.

import com.penx.messenger.enums.MessageType;
import jakarta.persistence.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "messages", uniqueConstraints = @UniqueConstraint(name = "uq_messages_client_request",
        columnNames = {"chat_id", "sender_id", "client_request_id"}))
public class Message {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "chat_id", nullable = false)
    private Chat chat;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "sender_id", nullable = false)
    private User sender;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private MessageType type;

    @Column(columnDefinition = "TEXT")
    private String text;

    @Column(name = "client_request_id", length = 36)
    private String clientRequestId;

    public String getClientRequestId() { return clientRequestId; }
    public void setClientRequestId(String value) { clientRequestId = value; }

    @Column(nullable = false)
    private LocalDateTime createdAt;

    public Message() {
    }

    public Message(Long id, Chat chat, User sender, MessageType type, String text, LocalDateTime createdAt) {
        this.id = id;
        this.chat = chat;
        this.sender = sender;
        this.type = type;
        this.text = text;
        this.createdAt = createdAt;
    }

    @PrePersist
    protected void onCreate() {
        if (this.createdAt == null) {
            this.createdAt = LocalDateTime.now();
        }
    }

    public Long getId() {
        return id;
    }

    public Chat getChat() {
        return chat;
    }

    public User getSender() {
        return sender;
    }

    public MessageType getType() {
        return type;
    }

    public String getText() {
        return text;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public void setChat(Chat chat) {
        this.chat = chat;
    }

    public void setSender(User sender) {
        this.sender = sender;
    }

    public void setType(MessageType type) {
        this.type = type;
    }

    public void setText(String text) {
        this.text = text;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    private Long replyToMessageId;
    @Column(name = "story_reply_id")
    private Long storyReplyId;
    public Long getStoryReplyId() { return storyReplyId; }
    public void setStoryReplyId(Long value) { storyReplyId = value; }
    private LocalDateTime editedAt;
    private LocalDateTime deletedAt;
    private Long editVersion;
    private Boolean forwarded;
    private String forwardedAuthorName;
    private Long forwardedAuthorId;
    @Column(length = 64)
    private String originalRequestHash;

    public Long getReplyToMessageId() { return replyToMessageId; }
    public void setReplyToMessageId(Long value) { replyToMessageId = value; }
    public LocalDateTime getEditedAt() { return editedAt; }
    public void setEditedAt(LocalDateTime value) { editedAt = value; }
    public LocalDateTime getDeletedAt() { return deletedAt; }
    public void setDeletedAt(LocalDateTime value) { deletedAt = value; }
    public long getEditVersion() { return editVersion == null ? 0 : editVersion; }
    public void incrementEditVersion() { editVersion = getEditVersion() + 1; }
    public boolean isForwarded() { return Boolean.TRUE.equals(forwarded); }
    public void setForwarded() { forwarded = true; }
    public String getOriginalRequestHash() { return originalRequestHash; }
    public void setOriginalRequestHash(String value) { originalRequestHash = value; }
    public String getForwardedAuthorName() { return forwardedAuthorName; }
    public void setForwardedAuthorName(String value) { forwardedAuthorName = value; }
    public Long getForwardedAuthorId() { return forwardedAuthorId; }
    public void setForwardedAuthorId(Long value) { forwardedAuthorId = value; }
}
