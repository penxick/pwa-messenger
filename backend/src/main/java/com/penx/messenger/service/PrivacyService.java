package com.penx.messenger.service;

import com.penx.messenger.entity.User;
import com.penx.messenger.entity.UserPrivacyRule;
import com.penx.messenger.exception.BadRequestException;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class PrivacyService {
    public static final String PRESENCE = "presence", EMAIL = "email", BIRTHDAY = "birthday",
        FORWARD = "forward", AVATAR = "avatar", BIO = "bio";
    private static final List<String> FIELDS = List.of(PRESENCE, EMAIL, BIRTHDAY, FORWARD, AVATAR, BIO);

    public enum Audience { EVERYONE, CONTACTS, NOBODY }
    public record Rule(Audience audience, List<Long> allow, List<Long> deny) {}

    @PersistenceContext
    private EntityManager em;

    @Transactional(readOnly = true)
    public Map<String, Rule> getSettings(long owner) {
        Map<String, Rule> settings = new LinkedHashMap<>();
        FIELDS.forEach(field -> settings.put(field, defaultRule(field)));
        findRules(List.of(owner), FIELDS).forEach(row -> settings.put(row.field, fromRow(row)));
        return settings;
    }

    @Transactional
    public Rule update(long owner, String field, Rule request) {
        if (!FIELDS.contains(field) || request == null || request.audience() == null) {
            throw new BadRequestException("Некорректная настройка конфиденциальности");
        }
        List<Long> allow = validateIds(owner, request.allow());
        List<Long> deny = validateIds(owner, request.deny());
        if (em.find(User.class, owner, LockModeType.PESSIMISTIC_WRITE) == null) {
            throw new org.springframework.security.access.AccessDeniedException("Нет доступа");
        }
        UserPrivacyRule row = em.find(UserPrivacyRule.class, new UserPrivacyRule.Key(owner, field));
        boolean create = row == null;
        if (create) row = new UserPrivacyRule(owner, field);
        row.audience = request.audience().name();
        row.allowIds = encode(allow);
        row.denyIds = encode(deny);
        if (create) em.persist(row);
        if (FORWARD.equals(field)) {
            em.createQuery("update ChatMember member set member.historyRevision = coalesce(member.historyRevision, 0) + 1"
                    + " where member.chat.id in (select forwarded.chat.id from Message forwarded"
                    + " where forwarded.forwardedAuthorId = :owner)")
                .setParameter("owner", owner).executeUpdate();
        }
        return new Rule(request.audience(), allow, deny);
    }

    private List<Long> validateIds(long owner, List<Long> ids) {
        if (ids == null) return List.of();
        if (ids.size() > 100 || ids.stream().anyMatch(id -> id == null || id <= 0 || id == owner)) {
            throw new BadRequestException("Некорректный список исключений");
        }
        return ids.stream().distinct().toList();
    }

    private static String encode(List<Long> ids) {
        return ids.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    private static List<Long> decode(String ids) {
        return ids.isEmpty() ? List.of() : Arrays.stream(ids.split(",")).map(Long::valueOf).toList();
    }

    private static Rule fromRow(UserPrivacyRule row) {
        return new Rule(Audience.valueOf(row.audience), decode(row.allowIds), decode(row.denyIds));
    }

    private static Rule defaultRule(String field) {
        return new Rule(EMAIL.equals(field) ? Audience.NOBODY : Audience.EVERYONE, List.of(), List.of());
    }

    @Transactional
    public void recordPresence(long owner, java.time.Instant instant) {
        em.createQuery("update User u set u.lastSeenAt = :seen where u.id = :owner"
                + " and (u.lastSeenAt is null or u.lastSeenAt < :seen)")
            .setParameter("owner", owner).setParameter("seen", instant).executeUpdate();
    }

    @Transactional(readOnly = true)
    public Map<Long, java.time.Instant> lastSeen(Collection<Long> owners) {
        if (owners.isEmpty()) return Map.of();
        return em.createQuery("select u.id, u.lastSeenAt from User u where u.id in :owners"
                + " and u.lastSeenAt is not null", Object[].class)
            .setParameter("owners", owners).getResultList().stream().collect(Collectors.toMap(
                row -> (Long) row[0], row -> (java.time.Instant) row[1]));
    }

    private List<UserPrivacyRule> findRules(Collection<Long> owners, Collection<String> fields) {
        return em.createQuery("select r from UserPrivacyRule r where r.userId in :owners and r.field in :fields", UserPrivacyRule.class)
            .setParameter("owners", owners).setParameter("fields", fields).getResultList();
    }

    @Transactional(readOnly = true)
    public Set<Long> visibleOwners(long viewer, Collection<Long> owners, String field) {
        return visibility(viewer, owners, List.of(field)).get(field);
    }

    @Transactional(readOnly = true)
    public Map<String, Set<Long>> visibility(long viewer, Collection<Long> owners, List<String> fields) {
        var rows = owners.isEmpty() ? List.<UserPrivacyRule>of() : findRules(owners, fields);
        var rulesByField = rows.stream().collect(Collectors.groupingBy(r -> r.field,
            Collectors.toMap(r -> r.userId, PrivacyService::fromRow)));
        Set<Long> contacts = rows.stream().anyMatch(r -> r.audience.equals("CONTACTS"))
            ? Set.copyOf(em.createQuery("select distinct peer.user.id from ChatMember peer, ChatMember me"
                + " where peer.chat = me.chat and me.user.id = :viewer and peer.user.id in :owners"
                + " and peer.chat.type = com.penx.messenger.enums.ChatType.PRIVATE"
                + " and exists (select m.id from Message m where m.chat = peer.chat"
                + " and m.sender = peer.user and m.deletedAt is null)", Long.class)
                .setParameter("viewer", viewer).setParameter("owners", owners).getResultList()) : Set.of();
        Map<String, Set<Long>> allowed = new LinkedHashMap<>();
        for (String field : fields) {
            Map<Long, Rule> byOwner = rulesByField.getOrDefault(field, Map.of());
            allowed.put(field, owners.stream().filter(owner -> {
                if (owner == viewer) return true;
                Rule rule = byOwner.getOrDefault(owner, defaultRule(field));
                return !rule.deny().contains(viewer) && (rule.allow().contains(viewer)
                    || rule.audience() == Audience.EVERYONE
                    || rule.audience() == Audience.CONTACTS && contacts.contains(owner));
            }).collect(Collectors.toSet()));
        }
        return allowed;
    }
}
