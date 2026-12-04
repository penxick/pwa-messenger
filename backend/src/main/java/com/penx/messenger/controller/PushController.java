package com.penx.messenger.controller;

import com.penx.messenger.service.CurrentUser;
import com.penx.messenger.service.PushNotificationService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController
@RequestMapping("/api/push")
public class PushController {
    private final PushNotificationService push;
    private final CurrentUser currentUser;
    public PushController(PushNotificationService push, CurrentUser currentUser) {
        this.push = push;
        this.currentUser = currentUser;
    }

    record Keys(String p256dh, String auth) {}
    record Subscription(String endpoint, Keys keys) {}
    @GetMapping("/public-key")
    public ResponseEntity<?> publicKey() {
        return push.configured() ? ResponseEntity.ok(Map.of("publicKey", push.publicKey()))
                : ResponseEntity.status(503).body(Map.of("message", "Web Push не настроен"));
    }
    @PostMapping("/subscribe")
    public Map<String, Boolean> subscribe(@RequestBody Subscription sub) {
        if (sub == null || sub.keys() == null) throw new com.penx.messenger.exception.BadRequestException("Пустая подписка");
        push.subscribe(currentUser.id(), sub.endpoint(), sub.keys().p256dh(), sub.keys().auth());
        return Map.of("ok", true);
    }
    @PostMapping("/unsubscribe")
    public Map<String, Boolean> unsubscribe(@RequestBody Map<String, String> data) {
        push.unsubscribe(currentUser.id(), data.get("endpoint"));
        return Map.of("ok", true);
    }
    @GetMapping("/status")
    public Map<String, Object> status() {
        long userId = currentUser.id();
        return Map.of("configured", push.configured(),
                      "subscriptions", push.subscriptionCount(userId));
    }

    @PostMapping("/test")
    public Map<String, Boolean> test() {
        push.sendTest(currentUser.id());
        return Map.of("queued", true);
    }
}
