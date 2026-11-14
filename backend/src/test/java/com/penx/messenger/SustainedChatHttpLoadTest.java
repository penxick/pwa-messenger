package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.dto.*;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import java.lang.management.ManagementFactory;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="server.address=127.0.0.1")
@ActiveProfiles("test")
@EnabledIfSystemProperty(named="penx.chat.load",matches="true")
class SustainedChatHttpLoadTest {
    static final String FIXTURE=UUID.randomUUID().toString();
    @DynamicPropertySource static void isolated(DynamicPropertyRegistry r) {
        if(Boolean.getBoolean("penx.chat.load.postgres")) {
            var target=LoadDatabaseSafety.verifiedPostgres();
            r.add("spring.datasource.url",target::url);r.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");
            r.add("spring.datasource.username",()->"penx_fixture");r.add("spring.datasource.password",()->System.getProperty("spring.datasource.password"));
        } else {
            r.add("spring.datasource.url",()->"jdbc:h2:mem:penx-load-"+FIXTURE+";MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
            r.add("spring.datasource.driver-class-name",()->"org.h2.Driver");r.add("spring.datasource.username",()->"sa");r.add("spring.datasource.password",()->"");
        }
        r.add("spring.jpa.hibernate.ddl-auto",()->"create-drop");r.add("app.files.upload-directory",()->"target/chat-load-uploads/"+FIXTURE);
    }
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    @Autowired ObjectMapper json;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired javax.sql.DataSource datasource;
    @Autowired com.penx.messenger.repository.MessageRepository messages;
    record Jvm(long epochMs,long cpuNanos,long heapUsed,long heapCommitted,long nonheapUsed,long gcCount,long gcMs,int threads) {}
    Jvm sample() {
        var memory=ManagementFactory.getMemoryMXBean();
        long gcCount=0,gcMs=0;
        for(var gc:ManagementFactory.getGarbageCollectorMXBeans()){gcCount+=Math.max(0,gc.getCollectionCount());gcMs+=Math.max(0,gc.getCollectionTime());}
        long cpu=((com.sun.management.OperatingSystemMXBean)ManagementFactory.getOperatingSystemMXBean()).getProcessCpuTime();assertTrue(cpu>=0,"Process CPU counter available");
        return new Jvm(System.currentTimeMillis(),cpu,memory.getHeapMemoryUsage().getUsed(),memory.getHeapMemoryUsage().getCommitted(),memory.getNonHeapMemoryUsage().getUsed(),gcCount,gcMs,ManagementFactory.getThreadMXBean().getThreadCount());
    }
    User user(String name) {var u=new User();u.setUsername(name);u.setPublicId(name);u.setEmail(name+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u);}
    @Test void pacedChatWorkloadRecordsBackendProcessResources() throws Exception {
        var people=new ArrayList<User>();var chatOwners=new LinkedHashMap<Long,Long>();var active=new ArrayList<Long>();var clients=new ArrayList<Map<String,Object>>();
        Process child=null;
        try {
            for(int i=0;i<4;i++) {
                var owner=user("loadowner"+i);people.add(owner);
                for(int j=0;j<12;j++) {
                    var peer=user("loadpeer"+i+"x"+j);people.add(peer);
                    long chat=chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(),peer.getPublicId())).getId();chatOwners.put(chat,owner.getId());
                    var rows=new ArrayList<Object[]>();
                    for(int k=0;k<(j==0?200:20);k++)rows.add(new Object[]{chat,peer.getId(),"Synthetic load "+k+" "+"x".repeat(500)});
                    jdbc.batchUpdate("insert into messages(chat_id,sender_id,type,text,created_at) values (?,?,'TEXT',?,CURRENT_TIMESTAMP)",rows);
                    if(j==0){active.add(chat);long cursor=jdbc.queryForObject("select max(id) from messages where chat_id=?",Long.class,chat);clients.add(Map.of("id",owner.getId(),"token",tokens.create(owner),"chat",chat,"cursor",cursor));}
                }
            }
            var builder=new ProcessBuilder("node","src/test/load/chat-load.mjs");
            builder.environment().put("PENX_LOAD_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_LOAD_USERS",json.writeValueAsString(clients));
            builder.environment().put("PENX_LOAD_PID",Long.toString(ProcessHandle.current().pid()));
            if(Boolean.getBoolean("penx.chat.load.postgres")) {
                builder.environment().put("PENX_LOAD_CONTAINER",System.getProperty("penx.load.container"));
                builder.environment().put("PENX_LOAD_INVOCATION",System.getProperty("penx.load.invocation"));
            }
            Path log=Path.of("target/sustained-chat-load.log");
            var samples=new ArrayList<Jvm>();samples.add(sample());
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(300);
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            while(!child.waitFor(1,TimeUnit.SECONDS)){samples.add(sample());assertTrue(System.nanoTime()<deadline,"Load timeout; see target/sustained-chat-load.log");}
            samples.add(sample());
            assertEquals(0,child.exitValue(),"Load failed; see target/sustained-chat-load.log");
            var client=json.readTree(Files.readString(Path.of("target/sustained-chat-client.json")));
            assertTrue(client.path("errors").isEmpty());assertEquals(4,client.path("state").size());
            for(int i=0;i<4;i++)assertEquals(200+client.path("state").get(i).path("sent").asInt(),messages.findByChatIdOrderByCreatedAtAsc(active.get(i)).size());
            var summaries=new LinkedHashMap<String,Object>();
            for(String phase:List.of("warmup","measured","idle")) {
                long start=client.path("phases").path(phase).path("startEpochMs").asLong(),end=client.path("phases").path(phase).path("endEpochMs").asLong();
                var rows=samples.stream().filter(row->row.epochMs()>=start&&row.epochMs()<=end).toList();assertTrue(rows.size()>=15);
                var first=rows.getFirst();var last=rows.getLast();double cpuMs=(last.cpuNanos()-first.cpuNanos())/1_000_000.0;
                summaries.put(phase,Map.of("sampleCount",rows.size(),"sampleWallMs",last.epochMs()-first.epochMs(),"cpuMs",cpuMs,"averageSingleCorePercent",100*cpuMs/(last.epochMs()-first.epochMs()),"heapMinBytes",rows.stream().mapToLong(Jvm::heapUsed).min().orElseThrow(),"heapMaxBytes",rows.stream().mapToLong(Jvm::heapUsed).max().orElseThrow(),"heapFirstBytes",first.heapUsed(),"heapLastBytes",last.heapUsed(),"gcCount",last.gcCount()-first.gcCount(),"gcMs",last.gcMs()-first.gcMs()));
            }
            var report=new LinkedHashMap<String,Object>();report.put("client",client);report.put("jvmSamples",samples);report.put("jvmPhaseSummary",summaries);
            report.put("javaVersion",System.getProperty("java.runtime.version"));report.put("availableProcessors",Runtime.getRuntime().availableProcessors());report.put("heapMaxBytes",Runtime.getRuntime().maxMemory());report.put("measuredAtUtc",java.time.Instant.now().toString());
            report.put("datasourceSafetyMode",Boolean.getBoolean("penx.chat.load.postgres")?"owned-disposable-postgres":"uuid-h2");
            report.put("datasourceGuardSha256",java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(Path.of("src/test/java/com/penx/messenger/LoadDatabaseSafety.java")))));
            report.put("postgresRunnerSha256",java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(Path.of("../scripts/Test-Postgres.ps1")))));
            try(var c=datasource.getConnection()){report.put("database",c.getMetaData().getDatabaseProductName());report.put("databaseVersion",c.getMetaData().getDatabaseProductVersion());}
            report.put("javaSourceSha256",java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(Path.of("src/test/java/com/penx/messenger/SustainedChatHttpLoadTest.java")))));
            json.writerWithDefaultPrettyPrinter().writeValue(Path.of("target/sustained-chat-load.json").toFile(),report);
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            for(var entry:chatOwners.entrySet())chats.deleteChat(entry.getKey(),entry.getValue(),true);
            for(var person:people)users.deleteById(person.getId());
        }
    }
}
