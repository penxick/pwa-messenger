package com.penx.messenger.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "message_forward_requests", uniqueConstraints =
    @UniqueConstraint(name = "uq_message_forward_actor_key", columnNames = {"sender_id", "request_id"}))
public class MessageForwardRequest {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long senderId;
    @Column(length = 36, nullable = false)
    private String requestId;
    @Column(length = 64, nullable = false)
    private String requestHash;
    @Column(columnDefinition = "TEXT", nullable = false)
    private String resultIds;

    protected MessageForwardRequest() {}

    public MessageForwardRequest(long senderId, String requestId, String requestHash, String resultIds) {
        this.senderId = senderId;
        this.requestId = requestId;
        this.requestHash = requestHash;
        this.resultIds = resultIds;
    }

    public String getRequestHash() { return requestHash; }
    public String getResultIds() { return resultIds; }
}
