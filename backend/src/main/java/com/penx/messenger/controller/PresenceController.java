package com.penx.messenger.controller;

import com.penx.messenger.service.CurrentUser;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/presence")
public class PresenceController {
    private static final Duration ONLINE_WINDOW = Duration.ofSeconds(55);
    private final Map<Long, Instant> lastSeen = new ConcurrentHashMap<>();
    private final CurrentUser currentUser;

    public PresenceController(CurrentUser currentUser) {
        this.currentUser = currentUser;
    }

    @PostMapping("/heartbeat")
    public ResponseEntity<Void> heartbeat() {
        lastSeen.put(currentUser.id(), Instant.now());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{userId}")
    public Map<String, Object> getStatus(@PathVariable Long userId) {
        Instant seen = lastSeen.get(userId);
        boolean online = seen != null && seen.isAfter(Instant.now().minus(ONLINE_WINDOW));
        return Map.of("userId", userId, "online", online);
    }
}
