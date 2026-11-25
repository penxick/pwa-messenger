package com.penx.messenger;

import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.GroupService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import javax.sql.DataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
@EnabledIfSystemProperty(named = "penx.group.postgres.test", matches = "true")
class GroupBatchDeletePostgresTest {
    @Autowired UserRepository users;
    @Autowired GroupService groups;
    @Autowired ChatService chats;
    @Autowired JdbcTemplate jdbc;
    @Autowired DataSource ds;
    @Autowired PlatformTransactionManager transactions;

    @Test void deletingGroupWithMoreThanOneBatchPreservesOtherGroupAndFiles() throws Exception {
        try (var connection = ds.getConnection()) {
            assertEquals("PostgreSQL", connection.getMetaData().getDatabaseProductName());
            assertTrue(connection.getMetaData().getURL().matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/penx_fixture"));
        }
        jdbc.execute(Files.readString(Path.of("..", "scripts", "sql", "Add-Stories.sql")));
        jdbc.execute(Files.readString(Path.of("..", "scripts", "sql", "Add-Groups.sql")));
        User a = user(), b = user();
        jdbc.update("INSERT INTO story_contact_pairs(user_low,user_high) VALUES (?,?)", Math.min(a.getId(), b.getId()), Math.max(a.getId(), b.getId()));
        long first = groups.create(a.getId(), "Batch", "", null, List.of(b.getId())).id();
        long other = groups.create(a.getId(), "Control", "", null, List.of(b.getId())).id();
        jdbc.update("INSERT INTO messages(chat_id,sender_id,type,text,created_at) SELECT ?,?,'TEXT','synthetic',CURRENT_TIMESTAMP FROM generate_series(1,300)", first, a.getId());
        var removed = chats.uploadAttachment(first, a.getId(), new MockMultipartFile("file", "removed.txt", "text/plain", "remove".getBytes()));
        var retained = chats.uploadAttachment(other, a.getId(), new MockMultipartFile("file", "retained.txt", "text/plain", "keep".getBytes()));
        String removedName = removed.getAttachments().getFirst().getStoredName();
        String retainedName = retained.getAttachments().getFirst().getStoredName();
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            groups.delete(a.getId(), first);
            status.setRollbackOnly();
        });
        assertEquals(301, jdbc.queryForObject("SELECT count(*) FROM messages WHERE chat_id=?", Integer.class, first));
        assertDoesNotThrow(() -> chats.requireAttachmentAccess(removedName, a.getId()));
        try (var file = chats.loadAttachmentAsResource(removedName).getInputStream()) {
            assertArrayEquals("remove".getBytes(), file.readAllBytes());
        }
        groups.delete(a.getId(), first);
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM messages WHERE chat_id=?", Integer.class, first));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM chat_members WHERE chat_id=?", Integer.class, first));
        assertThrows(RuntimeException.class, () -> chats.requireAttachmentAccess(removedName, a.getId()));
        assertDoesNotThrow(() -> chats.requireAttachmentAccess(retainedName, a.getId()));
        assertThrows(RuntimeException.class, () -> chats.loadAttachmentAsResource(removedName));
        try (var file = chats.loadAttachmentAsResource(retainedName).getInputStream()) {
            assertArrayEquals("keep".getBytes(), file.readAllBytes());
        }
    }

    private User user() {
        String id = "batch" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        User user = new User(); user.setUsername(id); user.setPublicId(id); user.setEmail(id + "@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }
}
