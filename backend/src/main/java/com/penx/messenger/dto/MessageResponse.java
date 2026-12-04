package com.penx.messenger.dto;

// DTO ответа с данными сообщения.
import com.penx.messenger.enums.MessageType;

import java.time.LocalDateTime;
import java.util.List;

public class MessageResponse {

    private Long id;
    private Long chatId;
    private UserResponse sender;
    private MessageType type;
    private String text;
    private LocalDateTime createdAt;
    private List<AttachmentResponse> attachments;
    private boolean readByRecipient;
    private boolean mediaViewed;
    private boolean mediaViewedByRecipient;
    private long viewCount;
    private long commentCount;
    private boolean own;
    public boolean isOwn() { return own; }
    public void setOwn(boolean value) { own = value; }
    public long getViewCount() { return viewCount; }
    public void setViewCount(long value) { viewCount = value; }
    public long getCommentCount() { return commentCount; }
    public void setCommentCount(long value) { commentCount = value; }

    public MessageResponse() {
    }

    public MessageResponse(Long id, Long chatId, UserResponse sender, MessageType type,
                           String text, LocalDateTime createdAt, List<AttachmentResponse> attachments) {
        this.id = id;
        this.chatId = chatId;
        this.sender = sender;
        this.type = type;
        this.text = text;
        this.createdAt = createdAt;
        this.attachments = attachments;
    }

    public boolean isReadByRecipient() { return readByRecipient; }
    public void setReadByRecipient(boolean value) { readByRecipient = value; }
    public boolean isMediaViewed() { return mediaViewed; }
    public void setMediaViewed(boolean value) { mediaViewed = value; }
    public boolean isMediaViewedByRecipient() { return mediaViewedByRecipient; }
    public void setMediaViewedByRecipient(boolean value) { mediaViewedByRecipient = value; }

    public Long getId() {
        return id;
    }

    public Long getChatId() {
        return chatId;
    }

    public UserResponse getSender() {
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

    public List<AttachmentResponse> getAttachments() {
        return attachments;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public void setChatId(Long chatId) {
        this.chatId = chatId;
    }

    public void setSender(UserResponse sender) {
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

    public void setAttachments(List<AttachmentResponse> attachments) {
        this.attachments = attachments;
    }

    public record Quote(Long id, String text, boolean unavailable) {}

    private long version;
    private Long storyReplyId;
    public Long getStoryReplyId() { return storyReplyId; }
    public void setStoryReplyId(Long value) { storyReplyId = value; }
    private LocalDateTime editedAt;
    private Quote reply;
    private boolean forwarded;
    private String forwardedAuthorName;
    private Long forwardedAuthorId;

    public long getVersion() { return version; }
    public void setVersion(long value) { version = value; }
    public LocalDateTime getEditedAt() { return editedAt; }
    public void setEditedAt(LocalDateTime value) { editedAt = value; }
    public Quote getReply() { return reply; }
    public void setReply(Quote value) { reply = value; }
    public boolean isForwarded() { return forwarded; }
    public void setForwarded(boolean value) { forwarded = value; }
    public String getForwardedAuthorName() { return forwardedAuthorName; }
    public void setForwardedAuthorName(String value) { forwardedAuthorName = value; }
    public Long getForwardedAuthorId() { return forwardedAuthorId; }
    public void setForwardedAuthorId(Long value) { forwardedAuthorId = value; }
}
