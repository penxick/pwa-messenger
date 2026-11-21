package com.penx.messenger.entity;

import jakarta.persistence.*;
import java.io.Serializable;

@Entity
@Table(name = "user_privacy_rules")
@IdClass(UserPrivacyRule.Key.class)
public class UserPrivacyRule {
    public record Key(Long userId, String field) implements Serializable {}

    @Id public Long userId;
    @Id @Column(length = 16) public String field;
    @Column(nullable = false, length = 16) public String audience;
    @Column(nullable = false, columnDefinition = "TEXT") public String allowIds;
    @Column(nullable = false, columnDefinition = "TEXT") public String denyIds;

    protected UserPrivacyRule() {}

    public UserPrivacyRule(long userId, String field) {
        this.userId = userId;
        this.field = field;
    }
}
