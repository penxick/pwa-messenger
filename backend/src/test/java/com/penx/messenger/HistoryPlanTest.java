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
class HistoryPlanTest {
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
        for (long chat : new long[]{target, other}) {
            for (String direction : new String[]{"asc", "desc"}) {
                queries.put((chat == target ? "sparse" : "dense") + "-" + direction,
                    "select m.*,u.*,c.* from messages m join users u on u.id=m.sender_id join chats c on c.id=m.chat_id where m.chat_id="
                    + chat + " and m.id>0 order by m.id " + direction + " limit 51");
            }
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
