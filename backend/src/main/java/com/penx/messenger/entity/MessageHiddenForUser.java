package com.penx.messenger.entity;

import jakarta.persistence.*;
import java.io.Serializable;

@Entity
@Table(name = "message_hidden_for_user", indexes = @Index(name = "idx_message_hidden_user", columnList = "user_id,message_id"))
@IdClass(MessageHiddenForUser.Key.class)
public class MessageHiddenForUser {
    public record Key(Long messageId, Long userId) implements Serializable {}

    @Id
    private Long messageId;
    @Id
    private Long userId;

    protected MessageHiddenForUser() {}

    public MessageHiddenForUser(long messageId, long userId) {
        this.messageId = messageId;
        this.userId = userId;
    }
}
