package com.penx.messenger.controller;

import com.penx.messenger.service.CurrentUser;
import com.penx.messenger.service.PrivacyService;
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

@RestController
@RequestMapping("/api/presence")
public class PresenceController {
    private static final Duration ONLINE_WINDOW = Duration.ofSeconds(55);
    private final CurrentUser currentUser;
    private final PrivacyService privacy;

    public PresenceController(CurrentUser currentUser, PrivacyService privacy) {
        this.currentUser = currentUser;
        this.privacy = privacy;
    }

    @PostMapping("/heartbeat")
    public ResponseEntity<Void> heartbeat() {
        Long userId = currentUser.id();
        Instant now = Instant.now();
        privacy.recordPresence(userId, now);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{userId}")
    public ResponseEntity<Map<String, Object>> getStatus(@PathVariable Long userId) {
        long viewer = currentUser.id();
        boolean visible = privacy.visibleOwners(viewer, java.util.List.of(userId), PrivacyService.PRESENCE).contains(userId);
        Instant seen = visible ? privacy.lastSeen(java.util.List.of(userId)).get(userId) : null;
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("userId", userId);
        body.put("online", seen != null && seen.isAfter(Instant.now().minus(ONLINE_WINDOW)));
        body.put("lastSeenAt", seen == null ? null : seen.toString());
        body.put("restricted", !visible);
        return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(body);
    }

    @GetMapping("/batch")
    public ResponseEntity<Map<Long, Boolean>> getStatuses(@RequestParam java.util.List<Long> ids) {
        long viewer = currentUser.id();
        if (ids.isEmpty() || ids.size() > 100 || ids.stream().anyMatch(id -> id == null || id <= 0)) {
            throw new com.penx.messenger.exception.BadRequestException("Нужно от 1 до 100 положительных идентификаторов");
        }
        var allowed = privacy.visibleOwners(viewer, ids, PrivacyService.PRESENCE);
        var lastSeen = privacy.lastSeen(allowed);
        Instant cutoff = Instant.now().minus(ONLINE_WINDOW);
        Map<Long, Boolean> statuses = new java.util.LinkedHashMap<>();
        for (Long id : ids) {
            Instant seen = lastSeen.get(id);
            statuses.put(id, allowed.contains(id) && seen != null && seen.isAfter(cutoff));
        }
        return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(statuses);
    }
}
