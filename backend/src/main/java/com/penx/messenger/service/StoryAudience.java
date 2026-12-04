package com.penx.messenger.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.util.Optional;

/** Determines story eligibility from messages actually exchanged in one private chat. */
@Component
public class StoryAudience {
    private final JdbcTemplate jdbc;

    public StoryAudience(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean canView(long authorId, long viewerId) {
        if (authorId == viewerId) return true;
        Long count = jdbc.queryForObject("SELECT count(*) FROM story_contact_pairs WHERE user_low=? AND user_high=?", Long.class,
                Math.min(authorId, viewerId), Math.max(authorId, viewerId));
        return count != null && count > 0;
    }

    /** The same chat must contain messages in both directions. */
    public Optional<Long> privateChat(long authorId, long viewerId) {
        if (authorId == viewerId) return Optional.empty();
        return jdbc.query("""
                SELECT c.id FROM chats c
                WHERE c.type = 'PRIVATE'
                  AND EXISTS (SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = ?)
                  AND EXISTS (SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = ?)
                ORDER BY c.id LIMIT 1
                """, (rs, row) -> rs.getLong(1), authorId, viewerId)
                .stream().findFirst();
    }
}
