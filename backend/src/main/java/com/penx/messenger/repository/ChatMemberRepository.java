package com.penx.messenger.repository;

// Репозиторий участников чата: отвечает за работу с таблицей chat_members.

import com.penx.messenger.entity.ChatMember;
import com.penx.messenger.enums.ChatType;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ChatMemberRepository extends JpaRepository<ChatMember, Long> {
    @org.springframework.data.jpa.repository.Query("select distinct m.user.id from ChatMember m where m.chat.id = :chatId and m.user.id <> :senderId and m.notificationsMuted = false")
    List<Long> findPushRecipientIds(@org.springframework.data.repository.query.Param("chatId") long chatId,
            @org.springframework.data.repository.query.Param("senderId") long senderId);
    @org.springframework.data.jpa.repository.EntityGraph(attributePaths = {"user", "chat"})
    List<ChatMember> findByChatIdIn(java.util.Collection<Long> ids);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select m from ChatMember m where m.chat.id = :chatId and m.user.id = :userId")
    java.util.Optional<ChatMember> findLockedMember(@org.springframework.data.repository.query.Param("chatId") long chatId, @org.springframework.data.repository.query.Param("userId") long userId);

    @org.springframework.data.jpa.repository.Query("select a.chat from ChatMember a, ChatMember b where a.chat = b.chat and a.user.id = :first and b.user.id = :second and a.chat.type = com.penx.messenger.enums.ChatType.PRIVATE and (select count(c) from ChatMember c where c.chat = a.chat) = 2 order by a.chat.id")
    List<com.penx.messenger.entity.Chat> findPrivatePair(@org.springframework.data.repository.query.Param("first") long first, @org.springframework.data.repository.query.Param("second") long second);
    List<ChatMember> findByUserId(long userId);
    List<ChatMember> findByChatId(long chatId);
    java.util.Optional<ChatMember> findByChatIdAndUserId(long chatId,long userId);
    long countByChatId(long chatId);
    List<ChatMember> findByChatIdAndUserIdIn(long chatId, java.util.Collection<Long> userIds);
    List<ChatMember> findByUserIdAndChatType(long userId, ChatType type);
}
