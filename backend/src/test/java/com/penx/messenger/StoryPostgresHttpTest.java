package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.dto.SendMessageRequest;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import com.penx.messenger.service.StoryCleanup;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import javax.sql.DataSource;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@ActiveProfiles("test")
@EnabledIfSystemProperty(named="penx.story.postgres.test", matches="true")
class StoryPostgresHttpTest {
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    @Autowired JdbcTemplate jdbc;
    @Autowired DataSource dataSource;
    @Autowired ObjectMapper json;
    @Autowired StoryCleanup cleanup;

    @Test void realHttpChecksAudienceViewsMediaAndExpiry() throws Exception {
        try (var c = dataSource.getConnection()) {
            assertEquals("PostgreSQL", c.getMetaData().getDatabaseProductName());
            assertTrue(c.getMetaData().getURL().matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/penx_fixture"));
        }
        String ddl = Files.readString(Path.of("..", "scripts", "sql", "Add-Stories.sql"));
        User legacyA=user(), legacyB=user();
        long legacyChat=chats.openPrivateChat(new OpenPrivateChatRequest(legacyA.getId(),legacyB.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(legacyChat,legacyA.getId(),"legacy a"));
        chats.sendMessage(new SendMessageRequest(legacyChat,legacyB.getId(),"legacy b"));
        jdbc.execute(ddl);
        jdbc.execute(Files.readString(Path.of("..", "scripts", "sql", "Add-Story-Audience.sql")));
        jdbc.execute(Files.readString(Path.of("..", "scripts", "sql", "Add-Story-Reply.sql")));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM story_contact_pairs WHERE user_low=? AND user_high=?",Integer.class,Math.min(legacyA.getId(),legacyB.getId()),Math.max(legacyA.getId(),legacyB.getId())));
        User parallelA=user(), parallelB=user();
        long parallelChat=chats.openPrivateChat(new OpenPrivateChatRequest(parallelA.getId(),parallelB.getPublicId())).getId();
        var gate=new java.util.concurrent.CountDownLatch(1);
        try (var executor=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first=executor.submit(() -> { gate.await(); return chats.sendMessage(new SendMessageRequest(parallelChat,parallelA.getId(),"parallel a")); });
            var second=executor.submit(() -> { gate.await(); return chats.sendMessage(new SendMessageRequest(parallelChat,parallelB.getId(),"parallel b")); });
            gate.countDown(); first.get(15,java.util.concurrent.TimeUnit.SECONDS); second.get(15,java.util.concurrent.TimeUnit.SECONDS);
        }
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM story_contact_pairs WHERE user_low=? AND user_high=?",Integer.class,Math.min(parallelA.getId(),parallelB.getId()),Math.max(parallelA.getId(),parallelB.getId())));
        User rollbackA=user(), rollbackB=user();
        long rollbackChat=chats.openPrivateChat(new OpenPrivateChatRequest(rollbackA.getId(),rollbackB.getPublicId())).getId();
        try (var connection=dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try (var insert=connection.prepareStatement("INSERT INTO messages(chat_id,sender_id,type,text,created_at) VALUES (?,?,'TEXT','rolled back',CURRENT_TIMESTAMP)")) {
                insert.setLong(1,rollbackChat); insert.setLong(2,rollbackA.getId()); insert.executeUpdate();
            }
            connection.rollback();
        }
        chats.sendMessage(new SendMessageRequest(rollbackChat,rollbackB.getId(),"only committed direction"));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM story_contact_pairs WHERE user_low=? AND user_high=?",Integer.class,Math.min(rollbackA.getId(),rollbackB.getId()),Math.max(rollbackA.getId(),rollbackB.getId())));
        if (Boolean.getBoolean("penx.story.browser.test")) {
            User browserA=user(),browserB=user();
            long browserChat=chats.openPrivateChat(new OpenPrivateChatRequest(browserA.getId(),browserB.getPublicId())).getId();
            chats.sendMessage(new SendMessageRequest(browserChat,browserA.getId(),"fixture a"));
            chats.sendMessage(new SendMessageRequest(browserChat,browserB.getId(),"fixture b"));
            var builder=new ProcessBuilder("node","../frontend/tests/browser/stories-real-http.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON",account(browserA));
            builder.environment().put("PENX_UI_B_JSON",account(browserB));
            Path log=Path.of("target/story-browser-http.log");
            Process child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            try {
                assertTrue(child.waitFor(90,java.util.concurrent.TimeUnit.SECONDS),"Story browser test timed out");
                assertEquals(0,child.exitValue(),"Story browser test failed; inspect isolated test log");
                assertTrue(Files.readString(log).contains("STORIES_BROWSER_HTTP_OK"));
            } finally { if(child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();} }
        }
        User author=user(), peer=user(), stranger=user();
        long chat=chats.openPrivateChat(new OpenPrivateChatRequest(author.getId(),peer.getPublicId())).getId();
        String a=tokens.create(author), b=tokens.create(peer), c=tokens.create(stranger);
        byte[] png=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
        String boundary="syntheticboundary";
        byte[] prefix=("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"fixture.png\"\r\nContent-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] suffix=("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8);
        var bytes=new java.io.ByteArrayOutputStream(); bytes.write(prefix); bytes.write(png); bytes.write(suffix);
        try (var client=HttpClient.newHttpClient()) {
            var create=request(client,a,"/api/stories","POST",bytes.toByteArray(),"multipart/form-data; boundary="+boundary);
            assertEquals(200,create.statusCode(),create.body());
            long id=json.readTree(create.body()).path("id").asLong(); assertTrue(id>0);
            String media="/api/stories/"+id+"/media", thumbnail="/api/stories/"+id+"/thumbnail", views="/api/stories/"+id+"/views";
            assertEquals(0,json.readTree(request(client,b,"/api/stories","GET",null,null).body()).size());
            assertEquals(0,json.readTree(request(client,c,"/api/stories","GET",null,null).body()).size());
            assertDenied(request(client,b,media,"GET",null,null));
            assertDenied(request(client,c,media,"GET",null,null));
            assertDenied(request(client,b,thumbnail,"GET",null,null));
            assertDenied(request(client,c,thumbnail,"GET",null,null));
            assertDenied(request(client,c,"/api/stories/"+id+"/compatible","GET",null,null));
            assertDenied(request(client,a,"/api/stories/"+id+"/compatible","GET",null,null));
            chats.sendMessage(new SendMessageRequest(chat,author.getId(),"synthetic message"));
            assertDenied(request(client,b,media,"GET",null,null));
            chats.sendMessage(new SendMessageRequest(chat,peer.getId(),"synthetic reply"));
            assertEquals(1,json.readTree(request(client,b,"/api/stories","GET",null,null).body()).size());
            assertEquals(1,json.readTree(request(client,b,"/api/stories?limit=1&offset=0","GET",null,null).body()).size());
            assertEquals(0,json.readTree(request(client,b,"/api/stories?limit=1&offset=1","GET",null,null).body()).size());
            var ownCreate=request(client,b,"/api/stories","POST",bytes.toByteArray(),"multipart/form-data; boundary="+boundary);
            assertEquals(200,ownCreate.statusCode());
            long ownId=json.readTree(ownCreate.body()).path("id").asLong();
            var firstPage=json.readTree(request(client,b,"/api/stories?limit=1&offset=0","GET",null,null).body());
            assertEquals(peer.getId().longValue(), firstPage.get(0).path("authorId").asLong());
            assertEquals(204,request(client,b,"/api/stories/"+ownId,"DELETE",null,null).statusCode());
            cleanup.cleanup();
            assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM stories WHERE id=?",Integer.class,ownId),"Удалённая до срока история должна удаляться при очистке");
            assertEquals(0,json.readTree(request(client,c,"/api/stories","GET",null,null).body()).size());
            assertEquals(200,request(client,b,media,"GET",null,null).statusCode());
            assertEquals(200,request(client,b,thumbnail,"GET",null,null).statusCode());
            var scopedBytes=new java.io.ByteArrayOutputStream(); scopedBytes.write(prefix); scopedBytes.write(png);
            scopedBytes.write(("\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"visibility\"\r\n\r\nSELECTED\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"selectedUserIds\"\r\n\r\n"+peer.getId()+"\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"saveToProfile\"\r\n\r\ntrue\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8));
            var scoped=request(client,a,"/api/stories","POST",scopedBytes.toByteArray(),"multipart/form-data; boundary="+boundary);
            assertEquals(200,scoped.statusCode(),scoped.body()); long scopedId=json.readTree(scoped.body()).path("id").asLong();
            assertEquals(200,request(client,b,"/api/stories/"+scopedId+"/media","GET",null,null).statusCode());
            assertDenied(request(client,c,"/api/stories/"+scopedId+"/thumbnail","GET",null,null));
            jdbc.update("INSERT INTO story_audience_entries(story_id,user_id,kind) VALUES (?,?,'EXCLUDED')",scopedId,peer.getId());
            assertFalse(json.readTree(request(client,b,"/api/stories/"+scopedId+"/reference","GET",null,null).body()).path("available").asBoolean());
            assertDenied(request(client,b,"/api/stories/"+scopedId+"/media","GET",null,null));
            assertDenied(request(client,b,"/api/stories/"+scopedId+"/views","POST",new byte[0],null));
            assertDenied(request(client,b,"/api/stories/"+scopedId+"/reply","POST","{\"text\":\"synthetic\"}".getBytes(StandardCharsets.UTF_8),"application/json"));
            assertDenied(request(client,b,"/api/stories/"+scopedId+"/views","GET",null,null));
            assertEquals(0,json.readTree(request(client,b,"/api/stories/profile/"+author.getId(),"GET",null,null).body()).size());
            jdbc.update("DELETE FROM story_audience_entries WHERE story_id=? AND user_id=? AND kind='EXCLUDED'",scopedId,peer.getId());
            jdbc.update("UPDATE stories SET expires_at=CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id=?",scopedId);
            cleanup.cleanup();
            assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM stories WHERE id=?",Integer.class,scopedId),"Сохранённая история должна пережить очистку после истечения срока");
            assertEquals(200,request(client,b,"/api/stories/"+scopedId+"/media","GET",null,null).statusCode());
            assertEquals(1,json.readTree(request(client,b,"/api/stories/profile/"+author.getId(),"GET",null,null).body()).size());
            assertEquals(0,json.readTree(request(client,c,"/api/stories/profile/"+author.getId(),"GET",null,null).body()).size());
            assertEquals(204,request(client,a,"/api/stories/"+scopedId,"DELETE",null,null).statusCode());
            assertDenied(request(client,b,"/api/stories/"+scopedId+"/media","GET",null,null));
            if (Boolean.getBoolean("penx.story.video.test")) {
                Path source=Files.createTempFile("story-fixture-", ".webm"), converted=Files.createTempFile("story-output-", ".mp4");
                try {
                    var generate=new ProcessBuilder("ffmpeg","-nostdin","-loglevel","error","-f","lavfi","-i","testsrc=size=160x120:rate=10","-f","lavfi","-i","sine=frequency=1000","-t","2","-c:v","libvpx","-c:a","libopus","-y",source.toString()).inheritIO().start();
                    assertEquals(0,generate.waitFor());
                    var multi=new java.io.ByteArrayOutputStream();
                    multi.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"synthetic.webm\"\r\nContent-Type: video/webm\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                    multi.write(Files.readAllBytes(source)); multi.write(suffix);
                    var upload=request(client,a,"/api/stories","POST",multi.toByteArray(),"multipart/form-data; boundary="+boundary);
                    assertEquals(200,upload.statusCode(),upload.body());
                    long videoId=json.readTree(upload.body()).path("id").asLong();
                    var videoReq=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/stories/"+videoId+"/compatible")).header("Authorization","Bearer "+b).GET().build();
                    var video=client.send(videoReq,HttpResponse.BodyHandlers.ofByteArray());
                    assertEquals(200,video.statusCode()); Files.write(converted,video.body());
                    var probe=new ProcessBuilder("ffprobe","-v","error","-show_entries","stream=codec_name","-of","csv=p=0",converted.toString()).start();
                    String codecs=new String(probe.getInputStream().readAllBytes(),StandardCharsets.UTF_8);
                    assertEquals(0,probe.waitFor()); assertTrue(codecs.contains("h264")); assertTrue(codecs.contains("aac"));
                    assertEquals(204,request(client,a,"/api/stories/"+videoId,"DELETE",null,null).statusCode());
                } finally { Files.deleteIfExists(source); Files.deleteIfExists(converted); }
            }
            assertDenied(request(client,c,views,"POST",new byte[0],null));
            assertEquals(204,request(client,b,views,"POST",new byte[0],null).statusCode());
            assertEquals(204,request(client,b,views,"POST",new byte[0],null).statusCode());
            var viewList=request(client,a,views,"GET",null,null);
            assertEquals(200,viewList.statusCode()); assertEquals(1,json.readTree(viewList.body()).size());
            assertEquals(1,json.readTree(request(client,a,views+"?limit=1&offset=0","GET",null,null).body()).size());
            assertEquals(0,json.readTree(request(client,a,views+"?limit=1&offset=1","GET",null,null).body()).size());
            assertDenied(request(client,b,views,"GET",null,null));
            jdbc.update("DELETE FROM messages WHERE chat_id=? AND sender_id=?",chat,peer.getId());
            assertEquals(200,request(client,b,media,"GET",null,null).statusCode());
            assertEquals(200,request(client,b,thumbnail,"GET",null,null).statusCode());
            chats.sendMessage(new SendMessageRequest(chat,peer.getId(),"synthetic new reply"));
            var reply=request(client,b,"/api/stories/"+id+"/reply","POST","{\"text\":\"synthetic story response\"}".getBytes(StandardCharsets.UTF_8),"application/json");
            assertEquals(204,reply.statusCode(),reply.body());
            for (long participant : List.of(author.getId(),peer.getId())) {
                var message=chats.getChatMessages(chat,participant).stream().filter(m -> "synthetic story response".equals(m.getText())).findFirst().orElseThrow();
                assertEquals(id,message.getStoryReplyId());
            }
            var reference=json.readTree(request(client,b,"/api/stories/"+id+"/reference","GET",null,null).body());
            assertTrue(reference.path("available").asBoolean());
            assertEquals(author.getId().longValue(),reference.path("authorId").asLong());
            assertEquals(author.getUsername(),reference.path("authorName").asText());
            var deniedReference=json.readTree(request(client,c,"/api/stories/"+id+"/reference","GET",null,null).body());
            assertFalse(deniedReference.path("available").asBoolean());
            assertTrue(deniedReference.path("authorId").isNull());
            assertDenied(request(client,b,"/api/stories/"+id,"DELETE",null,null));
            jdbc.update("UPDATE stories SET expires_at=CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id=?",id);
            assertFalse(json.readTree(request(client,b,"/api/stories/"+id+"/reference","GET",null,null).body()).path("available").asBoolean());
            assertDenied(request(client,b,media,"GET",null,null));
            assertDenied(request(client,b,thumbnail,"GET",null,null));
            assertDenied(request(client,b,views,"POST",new byte[0],null));
            assertEquals(0,json.readTree(request(client,b,"/api/stories","GET",null,null).body()).size());
            assertTrue(chats.getChatMessages(chat,author.getId()).stream().anyMatch(m -> "synthetic story response".equals(m.getText()) && Objects.equals(id,m.getStoryReplyId())));
            jdbc.update("UPDATE stories SET save_to_profile=TRUE WHERE id=?",id);
            assertTrue(json.readTree(request(client,b,"/api/stories/"+id+"/reference","GET",null,null).body()).path("available").asBoolean());
            assertEquals(204,request(client,a,"/api/stories/"+id,"DELETE",null,null).statusCode());
            assertFalse(json.readTree(request(client,b,"/api/stories/"+id+"/reference","GET",null,null).body()).path("available").asBoolean());
            assertTrue(chats.getChatMessages(chat,peer.getId()).stream().anyMatch(m -> "synthetic story response".equals(m.getText()) && Objects.equals(id,m.getStoryReplyId())));
            var second=request(client,a,"/api/stories","POST",bytes.toByteArray(),"multipart/form-data; boundary="+boundary);
            assertEquals(200,second.statusCode());
            long secondId=json.readTree(second.body()).path("id").asLong();
            assertEquals(204,request(client,a,"/api/stories/"+secondId,"DELETE",null,null).statusCode());
            assertDenied(request(client,b,"/api/stories/"+secondId+"/media","GET",null,null));
        }
        long before=jdbc.queryForObject("SELECT count(*) FROM messages",Long.class);
        jdbc.execute("DROP TRIGGER IF EXISTS penx_story_contact_pair_on_message ON messages; DROP FUNCTION IF EXISTS penx_record_story_contact_pair(); DROP TABLE story_audience_entries; DROP TABLE story_views; DROP TABLE stories; DROP TABLE story_contact_pairs;");
        assertEquals(before,jdbc.queryForObject("SELECT count(*) FROM messages",Long.class));
        jdbc.execute(ddl);
        jdbc.execute(ddl);
        assertEquals(before,jdbc.queryForObject("SELECT count(*) FROM messages",Long.class));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM story_contact_pairs WHERE user_low=? AND user_high=?",Integer.class,Math.min(legacyA.getId(),legacyB.getId()),Math.max(legacyA.getId(),legacyB.getId())));
    }
    private void assertDenied(HttpResponse<String> response) { assertTrue(response.statusCode()>=400 && response.statusCode()<500,"expected denial, got "+response.statusCode()); }
    private String account(User user) throws Exception { return json.writeValueAsString(Map.of("user",Map.of("id",user.getId(),"username",user.getUsername(),"publicId",user.getPublicId()),"token",tokens.create(user))); }
    private HttpResponse<String> request(HttpClient client,String token,String path,String method,byte[] body,String type) throws Exception {
        var req=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).header("Authorization","Bearer "+token);
        if(type!=null) req.header("Content-Type",type);
        req.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofByteArray(body));
        return client.send(req.build(),HttpResponse.BodyHandlers.ofString());
    }
    private User user() {
        String id="story"+UUID.randomUUID().toString().replace("-","").substring(0,15);
        User u=new User(); u.setUsername(id);u.setPublicId(id);u.setEmail(id+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u);
    }
}
