package com.penx.messenger;

import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.GroupService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import javax.sql.DataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
@EnabledIfSystemProperty(named = "penx.group.postgres.test", matches = "true")
class GroupConstraintMigrationPostgresTest {
    @Autowired DataSource ds;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired GroupService groups;

    @Test void preservesUnrelatedCompositeChecksOnFirstAndRepeatedMigration() throws Exception {
        try (var connection = ds.getConnection()) {
            assertEquals("PostgreSQL", connection.getMetaData().getDatabaseProductName());
            assertTrue(connection.getMetaData().getURL().matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/penx_fixture"));
        }
        jdbc.execute("ALTER TABLE chats ADD COLUMN review_flag BOOLEAN NOT NULL DEFAULT TRUE");
        jdbc.execute("ALTER TABLE chats ADD CONSTRAINT unrelated_chat_check CHECK (type <> 'PRIVATE' OR review_flag)");
        jdbc.execute("ALTER TABLE chat_members ADD COLUMN review_flag BOOLEAN NOT NULL DEFAULT TRUE");
        jdbc.execute("ALTER TABLE chat_members ADD CONSTRAINT unrelated_member_check CHECK (role <> 'MEMBER' OR review_flag)");
        jdbc.execute(Files.readString(Path.of("..", "scripts", "sql", "Add-Stories.sql")));
        String migration = Files.readString(Path.of("..", "scripts", "sql", "Add-Groups.sql"));
        jdbc.execute("ALTER TABLE chats ADD CONSTRAINT unexpected_type_check CHECK (length(type) < 30)");
        assertThrows(RuntimeException.class, () -> jdbc.execute(migration));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM pg_constraint WHERE conname='unexpected_type_check'", Integer.class));
        jdbc.execute("ALTER TABLE chats DROP CONSTRAINT unexpected_type_check");
        jdbc.execute(migration);
        jdbc.execute(migration);
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM pg_constraint WHERE conname IN ('unrelated_chat_check','unrelated_member_check')", Integer.class));
        User owner = user(), peer = user();
        jdbc.update("INSERT INTO story_contact_pairs(user_low,user_high) VALUES (?,?)", Math.min(owner.getId(),peer.getId()), Math.max(owner.getId(),peer.getId()));
        long id = groups.create(owner.getId(), "Migration test", "", null, List.of(peer.getId())).id();
        assertEquals("GROUP", jdbc.queryForObject("SELECT type FROM chats WHERE id=?", String.class,id));
        assertEquals("OWNER", jdbc.queryForObject("SELECT role FROM chat_members WHERE chat_id=? AND user_id=?", String.class,id,owner.getId()));
        assertThrows(RuntimeException.class, () -> jdbc.update("UPDATE chat_members SET review_flag=FALSE WHERE chat_id=? AND user_id=?",id,peer.getId()));
    }

    private User user() {
        String id="mig"+UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        User user = new User(); user.setUsername(id); user.setPublicId(id); user.setEmail(id+"@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }
}
