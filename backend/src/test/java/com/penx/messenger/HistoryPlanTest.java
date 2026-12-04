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
        long[] bindings = ascending ? new long[]{chat, 0, user, 0, 51} : new long[]{chat, 0, user, 51};
        assertEquals(bindings.length, sql.chars().filter(character -> character == '?').count());
        for (long binding : bindings) sql = sql.replaceFirst("\\?", Long.toString(binding));
        return sql;
    }
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired com.penx.messenger.repository.ChatMemberRepository memberships;
    @Autowired com.penx.messenger.repository.MessageRepository messages;
    @Autowired com.fasterxml.jackson.databind.ObjectMapper json;
    @Autowired jakarta.persistence.EntityManager em;
    private User user(String name) {
        var user = new User(); user.setUsername(name); user.setPublicId(name);
        user.setEmail(name + "@test.invalid"); user.setPassword("synthetic");
        return users.saveAndFlush(user);
    }
    record Query(String sql,java.util.List<Object> bindings,int expectedRows) {}
    private String capture(Runnable call) {
        CAPTURE.get().clear();call.run();
        var rows=CAPTURE.get().stream().filter(sql->sql.startsWith("select ")).toList();
        assertEquals(1,rows.size(),"One actual repository SELECT expected");return rows.getFirst();
    }
    private java.util.Map<String,Object> explain(Query query) {
        assertEquals(query.bindings().size(),query.sql().chars().filter(c->c=='?').count());
        return jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<java.util.Map<String,Object>>)connection->{
            var savepoint=connection.setSavepoint();
            long pipelineStart=System.nanoTime(),stageStart=pipelineStart;String stage="explain";
            try {
                try(var setting=connection.createStatement()){setting.execute("set local statement_timeout='5000ms'");}
                String plan;
                try(var statement=connection.prepareStatement("explain (analyze,buffers,format json) "+query.sql())) {
                    for(int i=0;i<query.bindings().size();i++)statement.setObject(i+1,query.bindings().get(i));
                    try(var result=statement.executeQuery()){assertTrue(result.next());plan=result.getString(1);}
                }
                stage="results";stageStart=System.nanoTime();
                var signatures=new java.util.ArrayList<String>();var firstColumns=new java.util.ArrayList<Long>();long countTotal=0;
                try(var statement=connection.prepareStatement(query.sql())) {
                    for(int i=0;i<query.bindings().size();i++)statement.setObject(i+1,query.bindings().get(i));
                    try(var result=statement.executeQuery()) {
                        int count=result.getMetaData().getColumnCount();
                        while(result.next()){firstColumns.add(result.getLong(1));if(query.sql().contains("count("))countTotal+=result.getLong(2);var row=new java.util.ArrayList<String>();for(int col=1;col<=count;col++)row.add(String.valueOf(result.getObject(col)));signatures.add(row.toString());}
                    }
                }
                assertEquals(query.expectedRows(),signatures.size());java.util.Collections.sort(signatures);
                String digest=java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(String.join("\n",signatures).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                var record=new java.util.LinkedHashMap<String,Object>();record.put("timedOut",false);record.put("plan",json.readTree(plan));record.put("rows",signatures.size());record.put("rowDigest",digest);record.put("firstColumns",firstColumns);if(query.sql().contains("count("))record.put("countTotal",countTotal);return record;
            } catch(java.sql.SQLException error) {
                if(!"57014".equals(error.getSQLState()))throw error;
                connection.rollback(savepoint);return java.util.Map.of("timedOut",true,"timeoutMs",5000,"sqlState","57014","cancelledStage",stage,"stageElapsedMs",(System.nanoTime()-stageStart)/1_000_000.0,"pipelineElapsedMs",(System.nanoTime()-pipelineStart)/1_000_000.0);
            } catch(java.io.IOException|java.security.NoSuchAlgorithmException error){throw new IllegalStateException(error);}
            finally {connection.rollback(savepoint);connection.releaseSavepoint(savepoint);}
        });
    }
    @Test void groupedLatestHandlesDenseOwnedHistory() throws Exception {
        String product=jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<String>)c->c.getMetaData().getDatabaseProductName());
        org.junit.jupiter.api.Assumptions.assumeTrue("PostgreSQL".equals(product));
        var owner=user("denseowner");var peers=new java.util.ArrayList<User>();var ids=new java.util.ArrayList<Long>();
        for(int i=0;i<12;i++){var peer=user("densepeer"+i);peers.add(peer);long chat=chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(),peer.getPublicId())).getId();ids.add(chat);jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) values (?,?,'TEXT','synthetic',now())",chat,peer.getId());}
        var bindings=new java.util.ArrayList<Object>(ids);
        var grouped=new Query(capture(()->messages.findLatestForChats(ids)),bindings,12);
        var control=new Query(capture(()->em.createQuery("select m from Message m join fetch m.sender join fetch m.chat where m.chat.id in :ids and m.id = (select max(last.id) from Message last where last.chat.id = m.chat.id)",com.penx.messenger.entity.Message.class).setParameter("ids",ids).getResultList()),bindings,12);
        var expected=new java.util.ArrayList<Long>();
        for(int i=0;i<12;i++){jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,49)",ids.get(i),peers.get(i).getId());expected.add(jdbc.queryForObject("select max(id) from messages where chat_id=?",Long.class,ids.get(i)));}
        var cases=new java.util.LinkedHashMap<String,Object>();
        for(int phase=0;phase<3;phase++) {
            if(phase==1){jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,99950)",ids.getFirst(),peers.getFirst().getId());expected.set(0,jdbc.queryForObject("select max(id) from messages where chat_id=?",Long.class,ids.getFirst()));}
            if(phase==2){var a=user("denseforeigna");var b=user("denseforeignb");long foreign=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),b.getPublicId())).getId();jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,100000)",foreign,a.getId());}
            jdbc.execute("analyze messages");
            var current=explain(grouped);assertEquals(false,current.get("timedOut"),"Grouped query completes within fixture bound");
            assertEquals(new java.util.HashSet<>(expected),new java.util.HashSet<>((java.util.List<?>)current.get("firstColumns")));
            var historical=explain(control);if(!Boolean.TRUE.equals(historical.get("timedOut")))assertEquals(current.get("rowDigest"),historical.get("rowDigest"));
            cases.put(new String[]{"small-owned","dense-owned","dense-owned-plus-foreign"}[phase],java.util.Map.of("ownedMessages",phase==0?600:100550,"foreignMessages",phase==2?100000:0,"expectedLatestIds",new java.util.ArrayList<>(expected),"grouped",current,"historicalControl",historical));
        }
        String ddl="create index fixture_dense_latest on messages(chat_id,id)";jdbc.execute(ddl);jdbc.execute("analyze messages");
        var indexed=explain(grouped);assertEquals(false,indexed.get("timedOut"));
        var finalCase=(java.util.Map<?,?>)cases.get("dense-owned-plus-foreign");
        assertEquals(((java.util.Map<?,?>)finalCase.get("grouped")).get("rowDigest"),indexed.get("rowDigest"));
        var indexedControl=explain(control);if(!Boolean.TRUE.equals(indexedControl.get("timedOut")))assertEquals(indexed.get("rowDigest"),indexedControl.get("rowDigest"));
        var report=new java.util.LinkedHashMap<String,Object>();report.put("scope","Current grouped and historical ORM control,3incremental synthetic distributions,12owned chats;prepared bindings/5s per-statement bound/savepoints;single warm fixed-order series,not HTTP/production/before-after capacity;candidate index only after all cases,transaction rollback");
        report.put("queries",java.util.Map.of("grouped",grouped,"historicalControl",control));report.put("cases",cases);report.put("candidateDdl",ddl);report.put("indexedFinal",indexed);report.put("indexedHistoricalControl",indexedControl);report.put("measuredAtUtc",java.time.Instant.now().toString());report.put("javaVersion",System.getProperty("java.runtime.version"));
        try(var c=jdbc.getDataSource().getConnection()){report.put("databaseVersion",c.getMetaData().getDatabaseProductVersion());}
        for(var entry:java.util.Map.of("testSourceSha256","src/test/java/com/penx/messenger/HistoryPlanTest.java","repositorySourceSha256","src/main/java/com/penx/messenger/repository/MessageRepository.java").entrySet())report.put(entry.getKey(),java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(java.nio.file.Files.readAllBytes(java.nio.file.Path.of(entry.getValue())))));
        json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target/dense-latest-plans.json").toFile(),report);
    }
    @Test void inspectFrequentRepositoryPlansOnSyntheticPostgres() throws Exception {
        String product=jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<String>)c->c.getMetaData().getDatabaseProductName());
        org.junit.jupiter.api.Assumptions.assumeTrue("PostgreSQL".equals(product));
        var owner=user("frequentowner");var peers=new java.util.ArrayList<User>();var ids=new java.util.ArrayList<Long>();
        for(int i=0;i<12;i++){var peer=user("frequentpeer"+i);peers.add(peer);long id=chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(),peer.getPublicId())).getId();ids.add(id);jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) values (?,?,'TEXT','synthetic',now())",id,peer.getId());}
        String memberSql=capture(()->memberships.findByUserId(owner.getId()));
        String latestSql=capture(()->messages.findLatestForChats(ids));
        // Historical correlated query is retained only as an explicit test control.
        String correlatedSql=capture(()->em.createQuery("select m from Message m join fetch m.sender join fetch m.chat where m.chat.id in :ids and m.id = (select max(last.id) from Message last where last.chat.id = m.chat.id)",com.penx.messenger.entity.Message.class).setParameter("ids",ids).getResultList());
        String unreadSql=capture(()->messages.countUnread(owner.getId()));
        String exactSql=capture(()->users.findByPublicId(peers.getFirst().getPublicId()));
        String prefixSql=capture(()->users.searchByPublicIdPrefix("rareplan",owner.getId(),org.springframework.data.domain.PageRequest.of(0,20)));
        var latestIds=new java.util.ArrayList<Long>();
        for(int i=0;i<12;i++){jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,49)",ids.get(i),peers.get(i).getId());latestIds.add(jdbc.queryForObject("select max(id) from messages where chat_id=?",Long.class,ids.get(i)));}
        var ownFirst=jdbc.queryForList("select id from messages where chat_id=? order by id",Long.class,ids.getFirst());
        jdbc.update("update chat_members set last_read_message_id=? where chat_id=? and user_id=?",ownFirst.get(24),ids.getFirst(),owner.getId());
        jdbc.update("update chat_members set cleared_through_message_id=? where chat_id=? and user_id=?",latestIds.get(1),ids.get(1),owner.getId());
        var foreignA=user("frequentforeigna");var foreignB=user("frequentforeignb");long foreign=chats.openPrivateChat(new OpenPrivateChatRequest(foreignA.getId(),foreignB.getPublicId())).getId();
        jdbc.update("insert into messages(chat_id,sender_id,type,text,created_at) select ?,?,'TEXT','synthetic',now() from generate_series(1,100000)",foreign,foreignA.getId());
        jdbc.execute("insert into users(username,public_id,email,password,created_at,email_verified) select 'fixture'||g,case when g<=20 then 'rareplan'||lpad(g::text,5,'0') else 'noiseplan'||lpad(g::text,5,'0') end,'fixture'||g||'@frequent.test.invalid','synthetic',now(),false from generate_series(1,20000) g");
        var extraChats=jdbc.queryForList("insert into chats(type,created_at) select 'PRIVATE',now() from generate_series(1,5000) returning id",Long.class);
        var extraUsers=jdbc.queryForList("select id from users where public_id like 'noiseplan%' order by id limit 10000",Long.class);
        var memberRows=new java.util.ArrayList<Object[]>();for(int i=0;i<5000;i++)for(int j=0;j<2;j++)memberRows.add(new Object[]{extraChats.get(i),extraUsers.get(i*2+j)});
        jdbc.batchUpdate("insert into chat_members(chat_id,user_id,role,joined_at,notifications_muted) values (?,?,'MEMBER',now(),false)",memberRows);
        for(String table:java.util.List.of("messages","chat_members","users"))jdbc.execute("analyze "+table);
        var queries=new java.util.LinkedHashMap<String,Query>();
        queries.put("memberships",new Query(memberSql,java.util.List.of(owner.getId()),12));
        queries.put("latest-correlated-control",new Query(correlatedSql,new java.util.ArrayList<Object>(ids),12));
        queries.put("latest",new Query(latestSql,new java.util.ArrayList<Object>(ids),12));
        queries.put("unread",new Query(unreadSql,java.util.List.of(owner.getId(),owner.getId(),owner.getId()),11));
        queries.put("public-id-exact",new Query(exactSql,java.util.List.of(peers.getFirst().getPublicId()),1));
        var prefixBindings=new java.util.ArrayList<Object>(java.util.List.of("rareplan",owner.getId()));if(prefixSql.contains("offset ?"))prefixBindings.add(0);prefixBindings.add(20);
        queries.put("public-id-prefix",new Query(prefixSql,prefixBindings,20));
        var before=new java.util.LinkedHashMap<String,java.util.Map<String,Object>>();queries.forEach((name,query)->before.put(name,explain(query)));
        var indexes=java.util.List.of("create index fixture_list_latest on messages(chat_id,id)","create index fixture_member_user on chat_members(user_id)","create index fixture_public_prefix on users(lower(public_id) text_pattern_ops)");
        for(String ddl:indexes)jdbc.execute(ddl);for(String table:java.util.List.of("messages","chat_members","users"))jdbc.execute("analyze "+table);
        var after=new java.util.LinkedHashMap<String,java.util.Map<String,Object>>();
        for(var entry:queries.entrySet()){var result=explain(entry.getValue());assertEquals(false,result.get("timedOut"),"Indexed fixture query completes");if(!Boolean.TRUE.equals(before.get(entry.getKey()).get("timedOut")))assertEquals(before.get(entry.getKey()).get("rowDigest"),result.get("rowDigest"));after.put(entry.getKey(),result);}
        assertEquals(new java.util.HashSet<>(latestIds),new java.util.HashSet<>((java.util.List<?>)after.get("latest").get("firstColumns")));
        assertEquals(java.util.List.of(peers.getFirst().getId()),after.get("public-id-exact").get("firstColumns"));
        assertEquals(525L,after.get("unread").get("countTotal"));
        assertEquals(jdbc.queryForList("select id from users where public_id like 'rareplan%' order by lower(public_id)",Long.class),after.get("public-id-prefix").get("firstColumns"));
        assertEquals(after.get("latest-correlated-control").get("rowDigest"),after.get("latest").get("rowDigest"),"New latest selection preserves complete fetched rows");
        em.clear();var list=chats.getUserChats(owner.getId());assertEquals(11,list.size());assertEquals(525,list.stream().mapToLong(com.penx.messenger.dto.UserChatResponse::getUnreadCount).sum());
        var report=new java.util.LinkedHashMap<String,Object>();report.put("scope","Actual Hibernate repository SQL; synthetic prepared bindings;600owned/100000foreign messages,20000extra users,5000extra private pairs;5s timeout/savepoints;candidate index set only inside rollback;single warm fixture,not HTTP/production or write-cost proof");
        report.put("queries",queries);report.put("candidateDdl",indexes);report.put("before",before);report.put("after",after);report.put("measuredAtUtc",java.time.Instant.now().toString());report.put("javaVersion",System.getProperty("java.runtime.version"));
        try(var c=jdbc.getDataSource().getConnection()){report.put("databaseVersion",c.getMetaData().getDatabaseProductVersion());}
        report.put("testSourceSha256",java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(java.nio.file.Files.readAllBytes(java.nio.file.Path.of("src/test/java/com/penx/messenger/HistoryPlanTest.java")))));
        json.writerWithDefaultPrettyPrinter().writeValue(java.nio.file.Path.of("target/frequent-sql-plans.json").toFile(),report);
        assertEquals(false,before.get("latest").get("timedOut"),"Latest list query must complete on sparse fixture without candidate indexes");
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
