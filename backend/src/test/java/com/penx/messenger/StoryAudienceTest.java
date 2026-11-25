package com.penx.messenger;

import com.penx.messenger.service.StoryAudience;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;

class StoryAudienceTest {
    @Test void emptyAndOneSidedChatsDoNotGrantAccessButMutualExchangeDoes() {
        var dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:story_audience;DB_CLOSE_DELAY=-1");
        var db = new JdbcTemplate(dataSource);
        db.execute("CREATE TABLE chats(id BIGINT PRIMARY KEY, type VARCHAR(20))");
        db.execute("CREATE TABLE chat_members(chat_id BIGINT, user_id BIGINT)");
        db.execute("CREATE TABLE messages(chat_id BIGINT, sender_id BIGINT)");
        db.execute("CREATE TABLE story_contact_pairs(user_low BIGINT, user_high BIGINT, PRIMARY KEY(user_low,user_high))");
        db.update("INSERT INTO chats VALUES (1,'PRIVATE'),(2,'GROUP')");
        db.update("INSERT INTO chat_members VALUES (1,1),(1,2),(2,1),(2,3)");
        db.update("INSERT INTO messages VALUES (2,1),(2,3)");
        var audience = new StoryAudience(db);
        assertTrue(audience.canView(1, 1));
        assertFalse(audience.canView(1, 2));
        assertFalse(audience.canView(1, 3), "a group is not a private exchange");
        assertFalse(audience.canView(1, 4));
        db.update("INSERT INTO messages VALUES (1,1)");
        assertFalse(audience.canView(1, 2));
        assertFalse(audience.canView(2, 1));
        db.update("INSERT INTO messages VALUES (1,2)");
        // PostgreSQL trigger and backfill are exercised in StoryPostgresHttpTest.
        db.update("INSERT INTO story_contact_pairs VALUES (1,2)");
        assertTrue(audience.canView(1, 2));
        assertTrue(audience.canView(2, 1));
        db.update("DELETE FROM messages WHERE chat_id=1");
        assertTrue(audience.canView(1, 2), "deleting history must not erase established eligibility");
        assertFalse(audience.canView(1, 3));
    }
}
