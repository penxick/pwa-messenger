package com.penx.messenger.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.entity.User;
import com.penx.messenger.exception.BadRequestException;
import com.penx.messenger.exception.PushCapacityException;
import jakarta.annotation.PreDestroy;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import org.springframework.transaction.annotation.Transactional;
import com.penx.messenger.entity.PushSubscriptionEntity;
import com.penx.messenger.repository.ChatMemberRepository;
import com.penx.messenger.repository.PushSubscriptionRepository;
import nl.martijndwars.webpush.Notification;
import nl.martijndwars.webpush.PushService;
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
import java.util.Set;
import java.util.HashSet;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.springframework.scheduling.concurrent.CustomizableThreadFactory;
import java.util.function.Supplier;

@Service
public class PushNotificationService {
    private static final Logger log = LoggerFactory.getLogger(PushNotificationService.class);
    private static final Set<String> SAFE_APPLE_REASONS = Set.of("BadAuthorizationHeader", "BadJwtToken",
        "BadVapidPublicKey", "VapidPkHashMismatch", "BadWebPushRequest", "BadTtl", "BadPath",
        "PayloadTooLarge", "TooManyRequests", "DeviceTokenNotForTopic", "Unregistered");
    private static final int MAX_SUBSCRIPTIONS = 12;
    private static final int DELIVERY_WORKERS = 4;
    private static final int DELIVERY_QUEUE_CAPACITY = 128;

    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(DELIVERY_WORKERS, DELIVERY_WORKERS,
        0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(DELIVERY_QUEUE_CAPACITY),
        new CustomizableThreadFactory("web-push-"));
    private final Set<Long> pendingTests = new HashSet<>();
    @PersistenceContext
    private EntityManager entityManager;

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
        return Math.toIntExact(subscriptions.countByUserId(userId));
    }

    public void sendTest(long userId) {
        if (!configured()) return;
        synchronized (pendingTests) {
            if (!pendingTests.add(userId)) return;
            if (!submit(() -> {
                try {
                    deliverToUsers(() -> List.of(userId), "PenxMessenger", "Проверка push-уведомлений", "/chats", 0L);
                } finally {
                    synchronized (pendingTests) {
                        pendingTests.remove(userId);
                    }
                }
            })) {
                pendingTests.remove(userId);
                throw new PushCapacityException();
            }
        }
    }

    @Transactional
    public void subscribe(long userId, String endpoint, String p256dh, String auth) {
        if (!configured()) throw new IllegalStateException("Web Push не настроен на сервере");
        if (!PushDestination.accepts(endpoint) ||
            p256dh == null || p256dh.length() > 512 || auth == null || auth.length() > 256) {
            throw new com.penx.messenger.exception.BadRequestException("Некорректная push-подписка");
        }
        // Serialize operations that add an endpoint to this receiver, including transfers.
        if (entityManager.find(User.class, userId, LockModeType.PESSIMISTIC_WRITE) == null) {
            throw new org.springframework.security.access.AccessDeniedException("Нет доступа");
        }
        PushSubscriptionEntity sub = subscriptions.findByEndpoint(endpoint).orElseGet(PushSubscriptionEntity::new);
        if ((sub.id == null || sub.userId != userId) && subscriptions.countByUserId(userId) >= MAX_SUBSCRIPTIONS) {
            throw new BadRequestException("Превышен лимит push-подписок");
        }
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
        sendToUsers(() -> members.findPushRecipientIds(chatId, senderId), senderName == null ? "Новое сообщение" : senderName,
                text == null ? "Новое вложение" : text.substring(0, Math.min(160, text.length())),
                "/chats/" + chatId, chatId);
    }

    public void notifyCommentReply(long chatId, long senderId, long recipientId) {
        if (recipientId == senderId) return;
        sendToUsers(() -> members.findPushRecipientIds(chatId, senderId).stream()
                        .filter(id -> id == recipientId).toList(),
                "Ответ на комментарий", "Вам ответили в канале", "/chats/" + chatId, chatId);
    }

    private void sendToUsers(Supplier<List<Long>> recipientSupplier, String title, String body, String url, long chatId) {
        if (!configured()) {
            log.warn("Push skipped: VAPID keys are not configured");
            return;
        }
        if (!submit(() -> deliverToUsers(recipientSupplier, title, body, url, chatId))) {
            log.warn("Push notification dropped: delivery queue is full, chat={}", chatId);
        }
    }

    private boolean submit(Runnable task) {
        try {
            executor.execute(task);
            return true;
        } catch (RejectedExecutionException rejected) {
            return false;
        }
    }

    @PreDestroy
    void stopDelivery() {
        executor.shutdownNow();
        synchronized (pendingTests) {
            pendingTests.clear();
        }
    }

    private void deliverToUsers(Supplier<List<Long>> recipientSupplier, String title, String body, String url, long chatId) {
        try {
            List<Long> recipients = recipientSupplier.get();
            log.info("Push event: chat={}, recipientCount={}, configured={}", chatId, recipients.size(), configured());
            for (Long recipient : recipients) {
                List<PushSubscriptionEntity> subs = subscriptions.findByUserId(recipient);
                log.info("Push recipient {}: subscriptions={}", recipient, subs.size());
                for (PushSubscriptionEntity sub : subs) {
                    if (!PushDestination.accepts(sub.endpoint)) {
                        log.warn("Push skipped: invalid stored destination, user={}", recipient);
                        continue;
                    }
                    try {
                        log.info("Push stage 1/5: preparing payload, user={}", recipient);
                        String json = mapper.writeValueAsString(Map.of(
                                "title", title, "body", body, "url", url, "chatId", chatId));
                        log.info("Push stage 2/5: payload prepared, user={}", recipient);
                        PushService push = new PushService(publicKey, privateKey, subject);
                        log.info("Push stage 3/5: VAPID PushService created, user={}", recipient);
                        // Prepare the encrypted Web Push request with the existing VAPID keys.
                        // Use a bounded HTTP client so a stalled push gateway cannot block forever.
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
                        String provider = pushProvider(post.getURI().getHost());
                        try (CloseableHttpClient client = HttpClients.custom()
                                    .setDnsResolver(PushDestination::resolve)
                                    .disableRedirectHandling()
                                    .build();
                             org.apache.http.client.methods.CloseableHttpResponse response = client.execute(post)) {
                            status = response.getStatusLine().getStatusCode();
                            if (status >= 400 && "apple".equals(provider) && response.getEntity() != null) {
                                String reason = readAppleReason(response.getEntity());
                                log.warn("Apple Push rejected: status={}, reason={}", status, reason);
                            }
                            log.info("Push stage 5/5: HTTP response received, user={}", recipient);
                        }
                        log.info("Push gateway result: user={}, provider={}, status={}", recipient, provider, status);
                        if (status == 404 || status == 410) {
                            subscriptions.deleteById(sub.id);
                            log.warn("Removed expired push subscription for user {}", recipient);
                        } else if (status < 200 || status >= 300) {
                            log.warn("Push gateway rejected notification: user={}, status={}", recipient, status);
                        }
                    } catch (Throwable e) {
                        log.warn("Push delivery failed: user={}, errorType={}", recipient, e.getClass().getSimpleName());
                    }
                }
            }
        } catch (Throwable e) {
            log.error("Push background task failed: errorType={}", e.getClass().getSimpleName());
        }
    }

    private static String pushProvider(String host) {
        String normalized = host.toLowerCase(java.util.Locale.ROOT).replaceFirst("\\.$", "");
        if (normalized.endsWith(".push.apple.com")) return "apple";
        if (normalized.equals("fcm.googleapis.com")) return "fcm";
        return "other";
    }

    private String readAppleReason(org.apache.http.HttpEntity entity) {
        try (var body = entity.getContent()) {
            var bytes = body.readNBytes(1025);
            if (bytes.length > 1024) return "Other";
            var json = mapper.readTree(bytes);
            String reason = json == null ? "" : json.path("reason").asText();
            return SAFE_APPLE_REASONS.contains(reason) ? reason : "Other";
        } catch (java.io.IOException ignored) {
            return "Unavailable";
        }
    }

}
