package com.penx.messenger;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.TokenService;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.dto.SendMessageRequest;
import org.springframework.mock.web.MockMultipartFile;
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
import java.nio.file.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="server.address=127.0.0.1")
@ActiveProfiles("test") @EnabledIfSystemProperty(named="penx.group.postgres.test",matches="true")
class GroupPostgresHttpTest {
    @LocalServerPort int port; @Autowired UserRepository users; @Autowired TokenService tokens; @Autowired JdbcTemplate jdbc; @Autowired DataSource ds; @Autowired ObjectMapper json; @Autowired ChatService chats;
    @Test void membershipRolesAndInvitations() throws Exception {
        try(var c=ds.getConnection()) { assertEquals("PostgreSQL",c.getMetaData().getDatabaseProductName()); assertTrue(c.getMetaData().getURL().matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/penx_fixture")); }
        jdbc.execute(Files.readString(Path.of("..","scripts","sql","Add-Stories.sql")));
        jdbc.execute(Files.readString(Path.of("..","scripts","sql","Add-Groups.sql")));
        if(Boolean.getBoolean("penx.group.browser.test")) {
            User ba=user(),bb=user(); long bc=chats.openPrivateChat(new OpenPrivateChatRequest(ba.getId(),bb.getPublicId())).getId();
            chats.sendMessage(new SendMessageRequest(bc,ba.getId(),"synthetic a")); chats.sendMessage(new SendMessageRequest(bc,bb.getId(),"synthetic b"));
            var builder=new ProcessBuilder("node","../frontend/tests/browser/groups-real-http.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port); builder.environment().put("PENX_UI_A_JSON",account(ba)); builder.environment().put("PENX_UI_B_JSON",account(bb));
            Path log=Path.of("target/group-browser-http.log"); Process child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            try { assertTrue(child.waitFor(90,java.util.concurrent.TimeUnit.SECONDS),"Group browser timed out"); assertEquals(0,child.exitValue(),"Group browser failed; see isolated log"); assertTrue(Files.readString(log).contains("GROUPS_BROWSER_HTTP_OK")); }
            finally { if(child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();} }
        }
        User a=user(),b=user(),c=user(); jdbc.update("INSERT INTO story_contact_pairs(user_low,user_high) VALUES (?,?)",Math.min(a.getId(),b.getId()),Math.max(a.getId(),b.getId()));
        String owner=tokens.create(a), participant=tokens.create(b), outsider=tokens.create(c);
        try(var client=HttpClient.newHttpClient()) {
            var create=req(client,owner,"/api/groups","POST","{\"name\":\"Synthetic group\",\"memberIds\":["+b.getId()+"]}"); assertEquals(200,create.statusCode(),create.body()); long id=json.readTree(create.body()).path("id").asLong(); assertTrue(id>0);
            assertEquals(200,req(client,participant,"/api/groups/"+id,"GET",null).statusCode()); assertEquals(403,req(client,outsider,"/api/groups/"+id,"GET",null).statusCode());
            assertEquals(403,req(client,participant,"/api/groups/"+id,"DELETE",null).statusCode());
            assertEquals(204,req(client,owner,"/api/groups/"+id+"/members/"+b.getId(),"PATCH","{\"role\":\"ADMIN\",\"canInvite\":false,\"canEditGroup\":false}").statusCode());
            assertEquals(403,req(client,participant,"/api/groups/"+id+"/invite/rotate","POST",null).statusCode());
            assertEquals(403,req(client,participant,"/api/groups/"+id,"PATCH","{\"name\":\"Denied\"}").statusCode());
            assertEquals(204,req(client,owner,"/api/groups/"+id+"/members/"+b.getId(),"PATCH","{\"role\":\"MEMBER\"}").statusCode());
            String message="{\"chatId\":"+id+",\"senderId\":"+b.getId()+",\"text\":\"synthetic\"}"; assertEquals(200,req(client,participant,"/api/chats/messages","POST",message).statusCode());
            var inv=req(client,owner,"/api/groups/"+id+"/invite/rotate","POST",null); assertEquals(200,inv.statusCode()); String token=json.readTree(inv.body()).path("token").asText();
            assertEquals(200,req(client,null,"/api/group-invites/"+token,"GET",null).statusCode());
            assertEquals(200,req(client,outsider,"/api/group-invites/"+token,"POST",null).statusCode());
            assertEquals(200,req(client,outsider,"/api/group-invites/"+token,"POST",null).statusCode());
            assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM chat_members WHERE chat_id=? AND user_id=?",Integer.class,id,c.getId()));
            var attachment=chats.uploadAttachment(id,a.getId(),new MockMultipartFile("file","synthetic.txt","text/plain","synthetic bytes".getBytes()));
            String file=attachment.getAttachments().getFirst().getUrl();
            assertEquals(200,req(client,outsider,file,"GET",null).statusCode());
            var banRequest=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/groups/"+id+"/members/"+c.getId()+"?ban=true")).header("Authorization","Bearer "+owner).DELETE().build();
            var joinRequest=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/group-invites/"+token)).header("Authorization","Bearer "+outsider).POST(HttpRequest.BodyPublishers.noBody()).build();
            var banFuture=client.sendAsync(banRequest,HttpResponse.BodyHandlers.ofString()); var joinFuture=client.sendAsync(joinRequest,HttpResponse.BodyHandlers.ofString());
            assertEquals(204,banFuture.get().statusCode()); assertTrue(Set.of(200,403).contains(joinFuture.get().statusCode()));
            assertEquals(403,req(client,outsider,"/api/groups/"+id,"GET",null).statusCode()); assertEquals(403,req(client,outsider,"/api/group-invites/"+token,"POST",null).statusCode());
            assertEquals(403,req(client,outsider,file,"GET",null).statusCode());
            assertEquals(204,req(client,owner,"/api/groups/"+id+"/bans/"+c.getId(),"DELETE",null).statusCode());
            assertEquals(200,req(client,outsider,"/api/group-invites/"+token,"POST",null).statusCode());
            assertEquals(204,req(client,owner,"/api/groups/"+id+"/members/"+c.getId(),"DELETE",null).statusCode());
            assertEquals(403,req(client,outsider,"/api/group-invites/"+token,"POST",null).statusCode());
            assertEquals(204,req(client,owner,"/api/groups/"+id+"/bans/"+c.getId(),"DELETE",null).statusCode());
            var rotated=req(client,owner,"/api/groups/"+id+"/invite/rotate","POST",null); assertEquals(200,rotated.statusCode()); assertTrue(req(client,outsider,"/api/group-invites/"+token,"GET",null).statusCode()>=400);
            var another=req(client,owner,"/api/groups","POST","{\"name\":\"Another group\",\"memberIds\":["+b.getId()+"]}"); assertEquals(200,another.statusCode()); long otherId=json.readTree(another.body()).path("id").asLong();
            String otherFile=chats.uploadAttachment(otherId,a.getId(),new MockMultipartFile("file","other.txt","text/plain","another synthetic file".getBytes())).getAttachments().getFirst().getUrl();
            assertEquals(204,req(client,owner,"/api/groups/"+id,"DELETE",null).statusCode());
            assertTrue(req(client,participant,"/api/groups/"+id,"GET",null).statusCode()>=400);
            assertEquals(200,req(client,participant,otherFile,"GET",null).statusCode());
        }
    }
    private User user() { String id="g"+UUID.randomUUID().toString().replace("-","").substring(0,14); User u=new User();u.setUsername(id);u.setPublicId(id);u.setEmail(id+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u); }
    private String account(User u) throws Exception { return json.writeValueAsString(Map.of("user",Map.of("id",u.getId(),"username",u.getUsername(),"publicId",u.getPublicId()),"token",tokens.create(u))); }
    private HttpResponse<String> req(HttpClient c,String token,String path,String method,String body) throws Exception { var r=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)); if(token!=null)r.header("Authorization","Bearer "+token); if(body!=null)r.header("Content-Type","application/json");r.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));return c.send(r.build(),HttpResponse.BodyHandlers.ofString()); }
}
