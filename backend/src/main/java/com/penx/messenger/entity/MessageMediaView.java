package com.penx.messenger.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;

/** A recipient has actually played a voice message or round video. */
@Entity
@Table(name = "message_media_view")
@IdClass(MessageMediaView.Key.class)
public class MessageMediaView {
    public record Key(Long messageId, Long userId) implements Serializable {}

    @Id private Long messageId;
    @Id private Long userId;

    protected MessageMediaView() {}
    public MessageMediaView(long messageId, long userId) {
        this.messageId = messageId;
        this.userId = userId;
    }
    public Long getMessageId() { return messageId; }
    public Long getUserId() { return userId; }
}
