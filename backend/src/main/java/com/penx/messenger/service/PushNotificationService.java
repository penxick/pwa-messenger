package com.penx.messenger.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.entity.PushSubscriptionEntity;
import com.penx.messenger.entity.ChatMember;
import com.penx.messenger.repository.ChatMemberRepository;
import com.penx.messenger.repository.PushSubscriptionRepository;
import nl.martijndwars.webpush.Notification;
import nl.martijndwars.webpush.PushService;
import org.apache.http.HttpResponse;
import org.apache.http.client.config.RequestConfig;
import org.apache.http.client.methods.HttpPost;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;
import nl.martijndwars.webpush.Encoding;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import java.security.Security;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

@Service
public class PushNotificationService {
    private static final Logger log = LoggerFactory.getLogger(PushNotificationService.class);
    private final PushSubscriptionRepository subscriptions;
    private final ChatMemberRepository members;
    private final ObjectMapper mapper;
    private final String publicKey;
    private final String privateKey;
    private final String subject;

    public PushNotificationService(PushSubscriptionRepository subscriptions,
                                   ChatMemberRepository members,
                                   ObjectMapper mapper,
                                   @Value("${push.vapid-public-key:}") String publicKey,
                                   @Value("${push.vapid-private-key:}") String privateKey,
                                   @Value("${push.vapid-subject:mailto:admin@penxio.ru}") String subject) {
        // Web Push 5.1.2 explicitly requests the JCA provider named "BC".
        // Having bcprov on the classpath alone does not register that provider.
        if (Security.getProvider(BouncyCastleProvider.PROVIDER_NAME) == null) {
            Security.addProvider(new BouncyCastleProvider());
        }
        this.subscriptions = subscriptions;
        this.members = members;
        this.mapper = mapper;
        this.publicKey = publicKey;
        this.privateKey = privateKey;
        this.subject = subject;
    }

    public boolean configured() { return !publicKey.isBlank() && !privateKey.isBlank(); }
    public String publicKey() { return publicKey; }

    public int subscriptionCount(long userId) {
        return subscriptions.findByUserId(userId).size();
    }

    public void sendTest(long userId) {
        sendToUsers(List.of(userId), "PenxMessenger", "Проверка push-уведомлений", "/chats", 0L);
    }

    public void subscribe(long userId, String endpoint, String p256dh, String auth) {
        if (!configured()) throw new IllegalStateException("Web Push не настроен на сервере");
        if (endpoint == null || endpoint.length() > 2048 || !(endpoint.startsWith("https://")) ||
            p256dh == null || p256dh.length() > 512 || auth == null || auth.length() > 256) {
            throw new IllegalArgumentException("Некорректная push-подписка");
        }
        PushSubscriptionEntity sub = subscriptions.findByEndpoint(endpoint).orElseGet(PushSubscriptionEntity::new);
        sub.userId = userId;
        sub.endpoint = endpoint;
        sub.p256dh = p256dh;
        sub.auth = auth;
        subscriptions.save(sub);
        log.info("Push subscription saved for user {}", userId);
    }

    public void unsubscribe(long userId, String endpoint) {
        subscriptions.findByEndpoint(endpoint).ifPresent(sub -> {
            if (sub.userId == userId) subscriptions.delete(sub);
        });
    }

    public void notifyChat(long chatId, long senderId, String senderName, String text) {
        List<Long> recipients = members.findByChatId(chatId).stream()
                .filter(member -> !member.isNotificationsMuted())
                .map(ChatMember::getUser)
                .map(user -> user.getId())
                .filter(id -> id != senderId)
                .distinct().toList();
        log.info("Push event: chat={}, recipientCount={}, configured={}",
                chatId, recipients.size(), configured());
        sendToUsers(recipients, senderName == null ? "Новое сообщение" : senderName,
                text == null ? "Новое вложение" : text.substring(0, Math.min(160, text.length())),
                "/chats/" + chatId, chatId);
    }

    private void sendToUsers(List<Long> recipients, String title, String body, String url, long chatId) {
        if (!configured()) {
            log.warn("Push skipped: VAPID keys are not configured");
            return;
        }
        // Keep delivery outside the request thread.
        CompletableFuture.runAsync(() -> {
            try {
                for (Long recipient : recipients) {
                    List<PushSubscriptionEntity> subs = subscriptions.findByUserId(recipient);
                    log.info("Push recipient {}: subscriptions={}", recipient, subs.size());
                    for (PushSubscriptionEntity sub : subs) {
                        try {
                            log.info("Push stage 1/5: preparing payload, user={}", recipient);
                            String json = mapper.writeValueAsString(Map.of(
                                    "title", title, "body", body, "url", url, "chatId", chatId));
                            log.info("Push stage 2/5: payload prepared, user={}", recipient);
                            PushService push = new PushService(publicKey, privateKey, subject);
                            log.info("Push stage 3/5: VAPID PushService created, user={}", recipient);
                            // Prepare the encrypted Web Push request with the existing VAPID keys.
                            // Use a bounded HTTP client so a stalled push gateway cannot block forever.
                            log.info("Push send started: user={}, endpointHost={}",
                                    recipient, endpointHost(sub.endpoint));
                            RequestConfig timeoutConfig = RequestConfig.custom()
                                    .setConnectTimeout(7000)
                                    .setSocketTimeout(10000)
                                    .setConnectionRequestTimeout(7000)
                                    .build();
                            HttpPost post = push.preparePost(
                                    new Notification(sub.endpoint, sub.p256dh, sub.auth, json),
                                    Encoding.AES128GCM);
                            log.info("Push stage 4/5: encrypted request created, user={}", recipient);
                            post.setConfig(timeoutConfig);
                            int status;
                            try (CloseableHttpClient client = HttpClients.createDefault();
                                 org.apache.http.client.methods.CloseableHttpResponse response = client.execute(post)) {
                                status = response.getStatusLine().getStatusCode();
                                log.info("Push stage 5/5: HTTP response received, user={}", recipient);
                            }
                            log.info("Push gateway result: user={}, status={}", recipient, status);
                            if (status == 404 || status == 410) {
                                subscriptions.deleteById(sub.id);
                                log.warn("Removed expired push subscription for user {}", recipient);
                            } else if (status < 200 || status >= 300) {
                                log.warn("Push gateway rejected notification: user={}, status={}", recipient, status);
                            }
                        } catch (Throwable e) {
                            log.error("Push CRITICAL failure at initialization/send, user={}", recipient, e);
                            if (e instanceof java.net.SocketTimeoutException ||
                                e instanceof org.apache.http.conn.ConnectTimeoutException) {
                                log.warn("Push send timed out: user={}, endpointHost={}, reason={}",
                                        recipient, endpointHost(sub.endpoint), e.toString());
                            } else {
                                log.warn("Push delivery failed for user {}: {}", recipient, e.toString());
                            }
                        }
                    }
                }
            } catch (Throwable e) {
                log.error("Push background task failed", e);
            }
        }).whenComplete((result, failure) -> {
            if (failure != null) log.error("Push asynchronous worker failed", failure);
        });
    }

    private static String endpointHost(String endpoint) {
        try {
            return java.net.URI.create(endpoint).getHost();
        } catch (Exception ignored) {
            return "invalid-endpoint";
        }
    }
}
