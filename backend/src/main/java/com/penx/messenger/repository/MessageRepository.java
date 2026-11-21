package com.penx.messenger.repository;

// Репозиторий сообщений: отвечает за работу с таблицей messages.

import com.penx.messenger.entity.Message;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MessageRepository extends JpaRepository<Message, Long> {
    java.util.Optional<Message> findByChatIdAndSenderIdAndClientRequestId(long chatId, long senderId, String clientRequestId);
    @org.springframework.data.jpa.repository.EntityGraph(attributePaths = {"sender", "chat"})
    List<Message> findByChatIdAndIdGreaterThanOrderByIdAsc(long chatId, long cleared);

    @org.springframework.data.jpa.repository.Query("select m from Message m join fetch m.sender join fetch m.chat where m.id in (select max(last.id) from Message last where last.chat.id in :ids group by last.chat.id)")
    List<Message> findLatestForChats(@org.springframework.data.repository.query.Param("ids") java.util.Collection<Long> ids);

    interface UnreadCount { Long getChatId(); Long getTotal(); }
    @org.springframework.data.jpa.repository.Query("select m.chat.id as chatId, count(m) as total from Message m, ChatMember cm where cm.user.id = :userId and cm.chat = m.chat and m.sender.id <> :userId and m.id > coalesce(cm.lastReadMessageId, 0) and m.id > coalesce(cm.clearedThroughMessageId, 0) and m.deletedAt is null and not exists (select h.messageId from MessageHiddenForUser h where h.messageId = m.id and h.userId = :userId) group by m.chat.id")
    List<UnreadCount> countUnread(@org.springframework.data.repository.query.Param("userId") long userId);
    List<Message> findByChatIdOrderByCreatedAtAsc(long chatId);
    java.util.Optional<Message> findTopByChatIdOrderByIdDesc(long chatId);


    String VISIBLE = " and m.deletedAt is null and m.id > :cleared"
            + " and not exists (select h.messageId from MessageHiddenForUser h"
            + " where h.messageId = m.id and h.userId = :userId)";

    @org.springframework.data.jpa.repository.Query("select m from Message m join fetch m.sender join fetch m.chat"
            + " where m.chat.id = :chatId" + VISIBLE + " order by m.id")
    List<Message> findVisibleHistory(long chatId, long cleared, long userId);

    @org.springframework.data.jpa.repository.Query("select m from Message m join fetch m.sender join fetch m.chat"
            + " where m.id in (select max(last.id) from Message last, ChatMember cm"
            + " where last.chat = cm.chat and cm.user.id = :userId and last.chat.id in :ids"
            + " and last.deletedAt is null and last.id > coalesce(cm.clearedThroughMessageId, 0)"
            + " and not exists (select h.messageId from MessageHiddenForUser h"
            + " where h.messageId = last.id and h.userId = :userId) group by last.chat.id)")
    List<Message> findLatestVisibleForChats(java.util.Collection<Long> ids, long userId);

    @org.springframework.data.jpa.repository.Query("select m from Message m join fetch m.sender join fetch m.chat"
            + " where m.chat.id = :chatId and m.id in :ids")
    List<Message> findActionMessages(long chatId, java.util.Collection<Long> ids);
}
