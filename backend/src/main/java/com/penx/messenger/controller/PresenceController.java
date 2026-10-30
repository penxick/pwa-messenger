package com.penx.messenger.controller;

import com.penx.messenger.service.CurrentUser;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RequestParam;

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

    @GetMapping("/batch")
    public ResponseEntity<Map<Long, Boolean>> getStatuses(@RequestParam java.util.List<Long> ids) {
        currentUser.id();
        if (ids.isEmpty() || ids.size() > 100 || ids.stream().anyMatch(id -> id == null || id <= 0)) {
            throw new com.penx.messenger.exception.BadRequestException("Нужно от 1 до 100 положительных идентификаторов");
        }
        Instant cutoff = Instant.now().minus(ONLINE_WINDOW);
        Map<Long, Boolean> statuses = new java.util.LinkedHashMap<>();
        for (Long id : ids) {
            Instant seen = lastSeen.get(id);
            statuses.put(id, seen != null && seen.isAfter(cutoff));
        }
        return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(statuses);
    }
}
