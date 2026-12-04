package com.penx.messenger.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "push_subscriptions", indexes = @Index(name = "idx_push_user", columnList = "user_id"))
public class PushSubscriptionEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    public Long id;
    @Column(name = "user_id", nullable = false)
    public Long userId;
    @Column(nullable = false, unique = true, length = 2048)
    public String endpoint;
    @Column(nullable = false, length = 512)
    public String p256dh;
    @Column(nullable = false, length = 256)
    public String auth;
}
