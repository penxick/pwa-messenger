package com.penx.messenger;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.JdbcTemplate;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest @ActiveProfiles("test") @Transactional
@org.springframework.context.annotation.Import(HistoryPlanTest.CaptureConfiguration.class)
class HistoryPlanTest {
    static final ThreadLocal<java.util.List<String>> CAPTURE = ThreadLocal.withInitial(java.util.ArrayList::new);
    @org.springframework.boot.test.context.TestConfiguration
    static class CaptureConfiguration {
        @org.springframework.context.annotation.Bean
        org.springframework.boot.autoconfigure.orm.jpa.HibernatePropertiesCustomizer sqlCapture() {
            return properties -> properties.put("hibernate.session_factory.statement_inspector",
                (org.hibernate.resource.jdbc.spi.StatementInspector) sql -> { CAPTURE.get().add(sql); return sql; });
        }
    }
    @org.junit.jupiter.api.AfterEach void clearCapture() { CAPTURE.remove(); }

    private String actualPageSql(long chat, long user, boolean ascending) {
        CAPTURE.get().clear();
        chats.getMessagePage(chat, user, null, ascending ? 0L : null, 50, null);
        var statements = CAPTURE.get().stream().filter(sql -> sql.contains(" from messages ")).toList();
        assertEquals(1, statements.size(), "Exactly one message selection expected");
        String sql = statements.getFirst();
        long[] bindings = ascending ? new long[]{chat, 0, 0, 51} : new long[]{chat, 0, 51};
        assertEquals(bindings.length, sql.chars().filter(character -> character == '?').count());
        for (long binding : bindings) sql = sql.replaceFirst("\\?", Long.toString(binding));
        return sql;
    }
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    private User user(String name) {
        var user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }
    @Test void compareHistoryIndexOnSyntheticPostgresData() throws Exception {
        String product = jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<String>) c -> c.getMetaData().getDatabaseProductName());
        org.junit.jupiter.api.Assumptions.assumeTrue("PostgreSQL".equals(product));
        var a = user("plana"); var b = user("planb"); var c = user("planc");
        long target = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        long other = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), c.getPublicId())).getId();
        jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,100)", target, a.getId());
        jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,100000)", other, a.getId());
        jdbc.execute("analyze messages");
        String sql = "select id from messages where chat_id=" + target + " and id>0 order by id desc limit 51";
        var expected = jdbc.queryForList(sql, Long.class);
        var before = jdbc.queryForList("explain (analyze, buffers) " + sql, String.class);
        var queries = new java.util.LinkedHashMap<String, String>();
        var ormQueries = new java.util.LinkedHashMap<String, String>();
        for (long chat : new long[]{target, other}) {
            for (String direction : new String[]{"asc", "desc"}) {
                ormQueries.put((chat == target ? "sparse" : "dense") + "-" + direction,
                    actualPageSql(chat, a.getId(), direction.equals("asc")));
                queries.put((chat == target ? "sparse" : "dense") + "-" + direction,
                    "select m.*,u.*,c.* from messages m join users u on u.id=m.sender_id join chats c on c.id=m.chat_id where m.chat_id="
                    + chat + " and m.id>0 order by m.id " + direction + " limit 51");
            }
        }
        var ormPlans = new StringBuilder("Captured Hibernate message-page SQL, synthetic numeric bindings; excludes other HTTP work.\n");
        var ormRows = new java.util.HashMap<String, java.util.List<java.util.Map<String, Object>>>();
        for (var entry : ormQueries.entrySet()) {
            ormRows.put(entry.getKey(), jdbc.queryForList(entry.getValue()));
            ormPlans.append("\nBEFORE ").append(entry.getKey()).append('\n').append(entry.getValue()).append('\n')
                .append(String.join("\n", jdbc.queryForList("explain (analyze, buffers) " + entry.getValue(), String.class)));
        }
        var plans = new StringBuilder("Synthetic joined message selection; excludes membership and attachment queries.\n");
        var originalRows = new java.util.HashMap<String, java.util.List<java.util.Map<String, Object>>>();
        for (var entry : queries.entrySet()) {
            originalRows.put(entry.getKey(), jdbc.queryForList(entry.getValue()));
            plans.append("\nBEFORE ").append(entry.getKey()).append('\n')
                .append(String.join("\n", jdbc.queryForList("explain (analyze, buffers) " + entry.getValue(), String.class)));
        }
        jdbc.execute("create index fixture_messages_chat_id on messages(chat_id,id)");
        jdbc.execute("analyze messages");
        var after = jdbc.queryForList("explain (analyze, buffers) " + sql, String.class);
        assertEquals(expected, jdbc.queryForList(sql, Long.class));
        assertEquals(51, expected.size());
        for (var entry : ormQueries.entrySet()) {
            assertEquals(ormRows.get(entry.getKey()), jdbc.queryForList(entry.getValue()));
            ormPlans.append("\nAFTER ").append(entry.getKey()).append('\n')
                .append(String.join("\n", jdbc.queryForList("explain (analyze, buffers) " + entry.getValue(), String.class)));
        }
        java.nio.file.Files.writeString(java.nio.file.Path.of("target", "history-orm-explain.txt"), ormPlans);
        for (var entry : queries.entrySet()) {
            assertEquals(originalRows.get(entry.getKey()), jdbc.queryForList(entry.getValue()));
            plans.append("\nAFTER ").append(entry.getKey()).append('\n')
                .append(String.join("\n", jdbc.queryForList("explain (analyze, buffers) " + entry.getValue(), String.class)));
        }
        java.nio.file.Files.writeString(java.nio.file.Path.of("target", "history-joined-explain.txt"), plans);
        java.nio.file.Files.writeString(java.nio.file.Path.of("target", "history-explain.txt"),
            "Synthetic: 100 target / 100000 other messages; ID selection only, not full ORM joins.\nBEFORE\n"
            + String.join("\n", before) + "\nAFTER\n" + String.join("\n", after));
    }
}
