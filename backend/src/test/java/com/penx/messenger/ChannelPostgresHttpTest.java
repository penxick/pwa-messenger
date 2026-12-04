package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.TokenService;
import com.penx.messenger.service.ChatService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import javax.sql.DataSource;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="server.address=127.0.0.1")
@ActiveProfiles("test") @EnabledIfSystemProperty(named="penx.channel.postgres.test",matches="true")
class ChannelPostgresHttpTest {
    @LocalServerPort int port; @Autowired UserRepository users; @Autowired TokenService tokens; @Autowired JdbcTemplate jdbc; @Autowired DataSource ds; @Autowired ObjectMapper json; @Autowired ChatService chats;
    @Test void privatePublicPostingCommentsAndConcurrentLimit() throws Exception {
        try(var c=ds.getConnection()) { assertEquals("PostgreSQL",c.getMetaData().getDatabaseProductName()); assertTrue(c.getMetaData().getURL().matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/penx_fixture")); }
        jdbc.execute(Files.readString(Path.of("..","scripts","sql","Add-Stories.sql")));
        jdbc.execute(Files.readString(Path.of("..","scripts","sql","Add-Groups.sql")));
        jdbc.execute(Files.readString(Path.of("..","scripts","sql","Add-Channels.sql")));
        if(Boolean.getBoolean("penx.channel.browser.test")) {
            User ba=user(),bb=user();
            var builder=new ProcessBuilder("node","../frontend/tests/browser/channels-real-http.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON",account(ba)); builder.environment().put("PENX_UI_B_JSON",account(bb));
            Path log=Path.of("target/channel-browser-http.log"); Process child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            try { assertTrue(child.waitFor(90,java.util.concurrent.TimeUnit.SECONDS),"Channel browser timed out"); assertEquals(0,child.exitValue(),"Channel browser failed; see isolated log"); assertTrue(Files.readString(log).contains("CHANNELS_BROWSER_HTTP_OK")); }
            finally { if(child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();} }
        }
        User a=user(),b=user(),c=user(),limitOwner=user(); String owner=tokens.create(a),subscriber=tokens.create(b),outsider=tokens.create(c),limiter=tokens.create(limitOwner);
        try(var client=HttpClient.newHttpClient()) {
            var create=req(client,owner,"/api/channels","POST","{\"name\":\"Synthetic channel\",\"visibility\":\"PUBLIC\",\"slug\":\"fixture_channel\"}");assertEquals(200,create.statusCode(),create.body());long id=json.readTree(create.body()).path("id").asLong();
            var other=req(client,outsider,"/api/channels","POST","{\"name\":\"Other\",\"visibility\":\"PUBLIC\",\"slug\":\"other_fixture\"}");assertEquals(200,other.statusCode(),other.body());long otherId=json.readTree(other.body()).path("id").asLong();
            assertEquals(409,req(client,outsider,"/api/channels/"+otherId,"PATCH","{\"slug\":\"fixture_channel\"}").statusCode());
            User ruser1=user(),ruser2=user(); String race1=tokens.create(ruser1),race2=tokens.create(ruser2);
            var s1=client.sendAsync(http(race1,"/api/channels","POST","{\"name\":\"Race\",\"visibility\":\"PUBLIC\",\"slug\":\"shared_fixture\"}"),HttpResponse.BodyHandlers.ofString());
            var s2=client.sendAsync(http(race2,"/api/channels","POST","{\"name\":\"Race\",\"visibility\":\"PUBLIC\",\"slug\":\"shared_fixture\"}"),HttpResponse.BodyHandlers.ofString());
            assertEquals(Set.of(200,409),Set.of(s1.get().statusCode(),s2.get().statusCode()));
            assertEquals(200,req(client,subscriber,"/api/channels/by-slug/fixture_channel","GET",null).statusCode());
            assertEquals(200,req(client,subscriber,"/api/channels/"+id+"/subscribe","POST",null).statusCode());
            String text="{\"chatId\":"+id+",\"senderId\":"+b.getId()+",\"text\":\"forbidden\"}";assertEquals(403,req(client,subscriber,"/api/chats/messages","POST",text).statusCode());
            assertThrows(org.springframework.security.access.AccessDeniedException.class,()->chats.uploadAttachment(id,b.getId(),new MockMultipartFile("file","x.txt","text/plain","synthetic".getBytes())));
            String multipart="--boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"round.webm\"\r\nContent-Type: video/webm\r\n\r\ninvalid-video\r\n--boundary--\r\n";
            var trim=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/chats/"+id+"/attachments?senderId="+b.getId()+"&trimStart=0&trimEnd=1"))
                .header("Authorization","Bearer "+subscriber).header("Content-Type","multipart/form-data; boundary=boundary")
                .POST(HttpRequest.BodyPublishers.ofString(multipart)).build();
            assertEquals(403,client.send(trim,HttpResponse.BodyHandlers.ofString()).statusCode());
            String body="{\"chatId\":"+id+",\"senderId\":"+a.getId()+",\"text\":\"synthetic post\"}";var sent=req(client,owner,"/api/chats/messages","POST",body);assertEquals(200,sent.statusCode(),sent.body());long post=json.readTree(sent.body()).path("id").asLong();
            assertTrue(json.readTree(sent.body()).path("sender").path("id").isNull()); assertTrue(json.readTree(sent.body()).path("own").asBoolean());
            var history=req(client,subscriber,"/api/chats/"+id+"/messages/page","GET",null); assertEquals(200,history.statusCode(),history.body());
            var received=json.readTree(history.body()).path("items").get(0); assertTrue(received.path("sender").path("id").isNull()); assertFalse(received.path("own").asBoolean());
            String base="/api/channels/"+id+"/posts/"+post;assertEquals(403,req(client,outsider,base+"/comments","GET",null).statusCode());
            var comment=req(client,subscriber,base+"/comments","POST","{\"text\":\"synthetic comment\"}");assertEquals(200,comment.statusCode(),comment.body());long commentId=json.readTree(comment.body()).path("id").asLong();
            assertEquals(200,req(client,owner,base+"/comments","POST","{\"text\":\"synthetic reply\",\"replyToId\":"+commentId+"}").statusCode());
            assertEquals(403,req(client,owner,base+"/comments/"+commentId,"PATCH","{\"text\":\"not mine\"}").statusCode());
            assertEquals(204,req(client,owner,base+"/comments/"+commentId,"DELETE",null).statusCode());
            assertEquals(204,req(client,subscriber,base+"/views","POST",null).statusCode());assertEquals(204,req(client,subscriber,base+"/views","POST",null).statusCode());
            assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM channel_post_views WHERE post_id=?",Integer.class,post));
            assertEquals(403,req(client,subscriber,"/api/channels/"+id,"DELETE",null).statusCode());
            var privateChannel=req(client,owner,"/api/channels","POST","{\"name\":\"Private\",\"visibility\":\"PRIVATE\"}");assertEquals(200,privateChannel.statusCode(),privateChannel.body());long priv=json.readTree(privateChannel.body()).path("id").asLong();assertEquals(403,req(client,outsider,"/api/channels/"+priv,"GET",null).statusCode());
            var invite=req(client,owner,"/api/channels/"+priv+"/invite/rotate","POST",null);assertEquals(200,invite.statusCode());String token=json.readTree(invite.body()).path("token").asText();assertEquals(200,req(client,outsider,"/api/channel-invites/"+token,"POST",null).statusCode());assertEquals(204,req(client,owner,"/api/channels/"+priv+"/members/"+c.getId()+"/ban","POST",null).statusCode());assertEquals(403,req(client,outsider,"/api/channel-invites/"+token,"POST",null).statusCode());
            for(int i=0;i<4;i++)assertEquals(200,req(client,limiter,"/api/channels","POST","{\"name\":\"Limit\",\"visibility\":\"PRIVATE\"}").statusCode());
            var r1=http(limiter,"/api/channels","POST","{\"name\":\"Race A\",\"visibility\":\"PRIVATE\"}");var r2=http(limiter,"/api/channels","POST","{\"name\":\"Race B\",\"visibility\":\"PRIVATE\"}");var f1=client.sendAsync(r1,HttpResponse.BodyHandlers.ofString());var f2=client.sendAsync(r2,HttpResponse.BodyHandlers.ofString());var statuses=List.of(f1.get().statusCode(),f2.get().statusCode());assertTrue(statuses.contains(200));assertEquals(5,jdbc.queryForObject("SELECT count(*) FROM channels WHERE owner_id=?",Integer.class,limitOwner.getId()));
        }
    }
    private User user(){String id="c"+UUID.randomUUID().toString().replace("-","").substring(0,14);User u=new User();u.setUsername(id);u.setPublicId(id);u.setEmail(id+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u);}
    private String account(User u) throws Exception { return json.writeValueAsString(Map.of("user",Map.of("id",u.getId(),"username",u.getUsername(),"publicId",u.getPublicId()),"token",tokens.create(u))); }
    private HttpRequest http(String token,String path,String method,String body){var r=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path));if(token!=null)r.header("Authorization","Bearer "+token);if(body!=null)r.header("Content-Type","application/json");return r.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body)).build();}
    private HttpResponse<String> req(HttpClient c,String token,String path,String method,String body)throws Exception{return c.send(http(token,path,method,body),HttpResponse.BodyHandlers.ofString());}
}
