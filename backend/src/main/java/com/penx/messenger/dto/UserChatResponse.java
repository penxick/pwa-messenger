package com.penx.messenger.dto;

// DTO ответа со списком чатов пользователя.
import com.penx.messenger.enums.ChatType;

import java.time.LocalDateTime;

public class UserChatResponse {

    private Long chatId;
    private ChatType type;
    private LocalDateTime createdAt;
    private UserResponse otherUser;
    private Long lastMessageId;
    private Long lastMessageSenderId;
    private String lastMessageText;
    private String lastMessageType;
    private LocalDateTime lastMessageAt;
    private boolean lastMessageRead;
    private boolean pinned;
    private boolean notificationsMuted;
    private long unreadCount;
    private String groupName;
    private String groupAvatarUrl;
    private String myRole;
    private com.penx.messenger.service.GroupService.Permissions myPermissions;
    public com.penx.messenger.service.GroupService.Permissions getMyPermissions() { return myPermissions; }
    public void setMyPermissions(com.penx.messenger.service.GroupService.Permissions value) { myPermissions=value; }
    public String getGroupName() { return groupName; }
    public void setGroupName(String value) { groupName = value; }
    public String getGroupAvatarUrl() { return groupAvatarUrl; }
    public void setGroupAvatarUrl(String value) { groupAvatarUrl = value; }
    public String getMyRole() { return myRole; }
    public void setMyRole(String value) { myRole = value; }

    public long getUnreadCount() { return unreadCount; }
    public void setUnreadCount(long value) { unreadCount = Math.max(0L, value); }

    public boolean isNotificationsMuted() { return notificationsMuted; }
    public void setNotificationsMuted(boolean muted) { this.notificationsMuted = muted; }


    public UserChatResponse() {
    }

    public UserChatResponse(Long chatId, ChatType type, LocalDateTime createdAt, UserResponse otherUser) {
        this.chatId = chatId;
        this.type = type;
        this.createdAt = createdAt;
        this.otherUser = otherUser;
    }

    public Long getLastMessageId() { return lastMessageId; }
    public void setLastMessageId(Long value) { lastMessageId = value; }
    public Long getLastMessageSenderId() { return lastMessageSenderId; }
    public void setLastMessageSenderId(Long value) { lastMessageSenderId = value; }
    public String getLastMessageText() { return lastMessageText; }
    public void setLastMessageText(String value) { lastMessageText = value; }
    public String getLastMessageType() { return lastMessageType; }
    public void setLastMessageType(String value) { lastMessageType = value; }
    public LocalDateTime getLastMessageAt() { return lastMessageAt; }
    public void setLastMessageAt(LocalDateTime value) { lastMessageAt = value; }
    public boolean isLastMessageRead() { return lastMessageRead; }
    public void setLastMessageRead(boolean value) { lastMessageRead = value; }
    public boolean isPinned() { return pinned; }
    public void setPinned(boolean value) { pinned = value; }

    public Long getChatId() {
        return chatId;
    }

    public ChatType getType() {
        return type;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public UserResponse getOtherUser() {
        return otherUser;
    }

    public void setChatId(Long chatId) {
        this.chatId = chatId;
    }

    public void setType(ChatType type) {
        this.type = type;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public void setOtherUser(UserResponse otherUser) {
        this.otherUser = otherUser;
    }

    private long historyRevision;
    private boolean commentsEnabled;
    public boolean isCommentsEnabled() { return commentsEnabled; }
    public void setCommentsEnabled(boolean value) { commentsEnabled = value; }

    public long getHistoryRevision() { return historyRevision; }
    public void setHistoryRevision(long value) { historyRevision = value; }
    private com.penx.messenger.enums.AttachmentType lastAttachmentType;

    public com.penx.messenger.enums.AttachmentType getLastAttachmentType() { return lastAttachmentType; }
    public void setLastAttachmentType(com.penx.messenger.enums.AttachmentType value) { lastAttachmentType = value; }
}
