package com.penx.messenger.repository;

// Репозиторий сообщений: отвечает за работу с таблицей messages.

import com.penx.messenger.entity.Message;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MessageRepository extends JpaRepository<Message, Long> {
    java.util.Optional<Message> findByChatIdAndSenderIdAndClientRequestId(long chatId, long senderId, String clientRequestId);
    @org.springframework.data.jpa.repository.EntityGraph(attributePaths = {"sender", "chat"})
    List<Message> findByChatIdAndIdGreaterThanOrderByIdAsc(long chatId, long cleared);

    @org.springframework.data.jpa.repository.Query("select m from Message m join fetch m.sender join fetch m.chat where m.chat.id in :ids and m.id = (select max(last.id) from Message last where last.chat.id = m.chat.id)")
    List<Message> findLatestForChats(@org.springframework.data.repository.query.Param("ids") java.util.Collection<Long> ids);

    interface UnreadCount { Long getChatId(); Long getTotal(); }
    @org.springframework.data.jpa.repository.Query("select m.chat.id as chatId, count(m) as total from Message m, ChatMember cm where cm.user.id = :userId and cm.chat = m.chat and m.sender.id <> :userId and m.id > coalesce(cm.lastReadMessageId, 0) and m.id > coalesce(cm.clearedThroughMessageId, 0) group by m.chat.id")
    List<UnreadCount> countUnread(@org.springframework.data.repository.query.Param("userId") long userId);
    List<Message> findByChatIdOrderByCreatedAtAsc(long chatId);
    java.util.Optional<Message> findTopByChatIdOrderByIdDesc(long chatId);

}
