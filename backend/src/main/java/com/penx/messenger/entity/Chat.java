package com.penx.messenger.entity;

// Сущность чата: описывает личный диалог между пользователями.

import com.penx.messenger.enums.ChatType;
import jakarta.persistence.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "chats")
public class Chat {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ChatType type;

    @Column(nullable = false)
    private LocalDateTime createdAt;

    public Chat() {
    }

    public Chat(Long id, ChatType type, LocalDateTime createdAt) {
        this.id = id;
        this.type = type;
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

    public ChatType getType() {
        return type;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public void setType(ChatType type) {
        this.type = type;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    private Long pinnedMessageId;

    @Column(length = 100)
    private String groupName;
    @Column(length = 500)
    private String groupDescription;
    @Column(columnDefinition = "TEXT")
    private String groupAvatar;

    public String getGroupName() { return groupName; }
    public void setGroupName(String value) { groupName = value; }
    public String getGroupDescription() { return groupDescription; }
    public void setGroupDescription(String value) { groupDescription = value; }
    public String getGroupAvatar() { return groupAvatar; }
    public void setGroupAvatar(String value) { groupAvatar = value; }

    public Long getPinnedMessageId() { return pinnedMessageId; }
    public void setPinnedMessageId(Long value) { pinnedMessageId = value; }
}
