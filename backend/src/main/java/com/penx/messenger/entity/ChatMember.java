package com.penx.messenger.entity;

// Сущность участника чата: показывает, какой пользователь состоит в каком чате.

import com.penx.messenger.enums.ChatMemberRole;
import jakarta.persistence.*;

import java.time.LocalDateTime;

@Entity
@org.hibernate.annotations.DynamicUpdate
@Table(
        name = "chat_members",
        uniqueConstraints = {
                @UniqueConstraint(columnNames = {"chat_id", "user_id"})
        }
)
public class ChatMember {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "chat_id", nullable = false)
    private Chat chat;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ChatMemberRole role;

    @Column(nullable = false)
    private LocalDateTime joinedAt;

    // Per-user read cursor and fixed pin position.
    @Column(name = "last_read_message_id")
    private Long lastReadMessageId;

    @Column(name = "cleared_through_message_id")
    private Long clearedThroughMessageId;

    public Long getClearedThroughMessageId() { return clearedThroughMessageId; }
    public void setClearedThroughMessageId(Long value) { clearedThroughMessageId = value; }

    @Column(name = "notifications_muted", nullable = false)
    private boolean notificationsMuted = false;

    public boolean isNotificationsMuted() { return notificationsMuted; }
    public void setNotificationsMuted(boolean muted) { this.notificationsMuted = muted; }

    @Column(name = "pinned_at")
    private LocalDateTime pinnedAt;
    @Column(nullable = false) private boolean canManageMembers;
    @Column(nullable = false) private boolean canDeleteMessages;
    @Column(nullable = false) private boolean canPinMessages;
    @Column(nullable = false) private boolean canEditGroup;
    @Column(nullable = false) private boolean canInvite;
    @Column(nullable = false) private boolean canPost;
    public boolean isCanManageMembers() { return canManageMembers; }
    public void setCanManageMembers(boolean v) { canManageMembers=v; }
    public boolean isCanDeleteMessages() { return canDeleteMessages; }
    public void setCanDeleteMessages(boolean v) { canDeleteMessages=v; }
    public boolean isCanPinMessages() { return canPinMessages; }
    public void setCanPinMessages(boolean v) { canPinMessages=v; }
    public boolean isCanEditGroup() { return canEditGroup; }
    public void setCanEditGroup(boolean v) { canEditGroup=v; }
    public boolean isCanInvite() { return canInvite; }
    public void setCanInvite(boolean v) { canInvite=v; }
    public boolean isCanPost() { return canPost; }
    public void setCanPost(boolean v) { canPost=v; }

    public Long getLastReadMessageId() { return lastReadMessageId; }
    public void setLastReadMessageId(Long value) { lastReadMessageId = value; }
    public LocalDateTime getPinnedAt() { return pinnedAt; }
    public void setPinnedAt(LocalDateTime value) { pinnedAt = value; }

    public ChatMember() {
    }

    public ChatMember(Long id, Chat chat, User user, ChatMemberRole role, LocalDateTime joinedAt) {
        this.id = id;
        this.chat = chat;
        this.user = user;
        this.role = role;
        this.joinedAt = joinedAt;
    }

    @PrePersist
    protected void onCreate() {
        if (this.joinedAt == null) {
            this.joinedAt = LocalDateTime.now();
        }
    }

    public Long getId() {
        return id;
    }

    public Chat getChat() {
        return chat;
    }

    public User getUser() {
        return user;
    }

    public ChatMemberRole getRole() {
        return role;
    }

    public LocalDateTime getJoinedAt() {
        return joinedAt;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public void setChat(Chat chat) {
        this.chat = chat;
    }

    public void setUser(User user) {
        this.user = user;
    }

    public void setRole(ChatMemberRole role) {
        this.role = role;
    }

    public void setJoinedAt(LocalDateTime joinedAt) {
        this.joinedAt = joinedAt;
    }

    private Long historyRevision;

    public long getHistoryRevision() { return historyRevision == null ? 0 : historyRevision; }
    public void incrementHistoryRevision() { historyRevision = getHistoryRevision() + 1; }
}
