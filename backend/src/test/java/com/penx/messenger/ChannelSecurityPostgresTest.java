package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.TokenService;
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
import java.nio.file.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="server.address=127.0.0.1")
@ActiveProfiles("test")
@EnabledIfSystemProperty(named="penx.channel.postgres.test",matches="true")
class ChannelSecurityPostgresTest {
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @Autowired TokenService tokens;
    @Autowired JdbcTemplate jdbc;
    @Autowired DataSource dataSource;
    @Autowired ObjectMapper json;

    @Test void isolatePublicationPathsCommentsAndConcurrentOwnership() throws Exception {
        try (var connection=dataSource.getConnection()) {
            assertEquals("PostgreSQL", connection.getMetaData().getDatabaseProductName());
            assertTrue(connection.getMetaData().getURL().matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/penx_fixture"));
        }
        for(String file:List.of("Add-Stories.sql","Add-Groups.sql","Add-Channels.sql")) jdbc.execute(Files.readString(Path.of("..","scripts","sql",file)));
        User owner=user(),subscriber=user(),other=user(),limited=user();
        String a=tokens.create(owner),b=tokens.create(subscriber),c=tokens.create(other),d=tokens.create(limited);
        try(var client=HttpClient.newHttpClient()) {
            long id=create(client,a,"PUBLIC","security_fixture"), otherId=create(client,c,"PUBLIC","security_second");
            assertEquals(200,send(client,b,"/api/channels/"+id+"/subscribe","POST",null).statusCode());
            assertEquals(400,send(client,a,"/api/channels/"+id+"/members/"+subscriber.getId(),"PATCH","{}").statusCode());
            assertEquals(403,send(client,b,"/api/chats/messages","POST","{\"chatId\":"+id+",\"senderId\":"+subscriber.getId()+",\"text\":\"forbidden\"}").statusCode());
            String boundary="SyntheticChannelBoundary";
            byte[] multipart=("--"+boundary+"\r\nContent-Disposition: form-data; name=\"senderId\"\r\n\r\n"+subscriber.getId()+"\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"fixture.txt\"\r\nContent-Type: text/plain\r\n\r\nsynthetic\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8);
            var upload=HttpRequest.newBuilder(uri("/api/chats/"+id+"/attachments")).header("Authorization","Bearer "+b).header("Content-Type","multipart/form-data; boundary="+boundary).POST(HttpRequest.BodyPublishers.ofByteArray(multipart)).build();
            assertEquals(403,client.send(upload,HttpResponse.BodyHandlers.ofString()).statusCode());
            var own=send(client,a,"/api/chats/messages","POST","{\"chatId\":"+id+",\"senderId\":"+owner.getId()+",\"text\":\"synthetic post\"}");
            assertEquals(200,own.statusCode()); long post=json.readTree(own.body()).path("id").asLong();
            String forward="{\"destinationChatId\":"+id+",\"ids\":["+post+"],\"clientRequestId\":\""+UUID.randomUUID()+"\",\"hideAuthor\":false}";
            assertEquals(403,send(client,b,"/api/chats/"+id+"/messages/forward","POST",forward).statusCode());
            assertEquals(200,send(client,c,"/api/channels/"+otherId+"/subscribe","POST",null).statusCode());
            String otherPostBody="{\"chatId\":"+otherId+",\"senderId\":"+other.getId()+",\"text\":\"second\"}";
            long otherPost=json.readTree(send(client,c,"/api/chats/messages","POST",otherPostBody).body()).path("id").asLong();
            String otherBase="/api/channels/"+otherId+"/posts/"+otherPost+"/comments";
            var otherCommentResponse=send(client,c,otherBase,"POST","{\"text\":\"second comment\"}");
            assertEquals(200,otherCommentResponse.statusCode()); long otherComment=json.readTree(otherCommentResponse.body()).path("id").asLong();
            String base="/api/channels/"+id+"/posts/"+post+"/comments";
            long comment=json.readTree(send(client,b,base,"POST","{\"text\":\"first\"}").body()).path("id").asLong();
            assertTrue(send(client,a,"/api/channels/"+id+"/posts/"+otherPost+"/comments","GET",null).statusCode()>=400);
            assertTrue(send(client,a,base,"POST","{\"text\":\"wrong parent\",\"replyToId\":"+otherComment+"}").statusCode()>=400);
            assertEquals(403,send(client,c,base,"GET",null).statusCode());
            assertEquals(204,send(client,b,"/api/channels/"+id+"/posts/"+post+"/views","POST",null).statusCode());
            assertEquals(204,send(client,b,"/api/channels/"+id+"/posts/"+post+"/views","POST",null).statusCode());
            assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM channel_post_views WHERE post_id=?",Integer.class,post));
            assertEquals(409,send(client,c,"/api/channels/"+otherId,"PATCH","{\"slug\":\"security_fixture\"}").statusCode());
            for(int i=0;i<4;i++) create(client,d,"PRIVATE",null);
            var req1=request(d,"/api/channels","POST","{\"name\":\"Race\",\"visibility\":\"PRIVATE\"}");
            var req2=request(d,"/api/channels","POST","{\"name\":\"Race\",\"visibility\":\"PRIVATE\"}");
            var first=client.sendAsync(req1,HttpResponse.BodyHandlers.ofString()); var second=client.sendAsync(req2,HttpResponse.BodyHandlers.ofString());
            assertTrue(List.of(first.get().statusCode(),second.get().statusCode()).contains(200));
            assertEquals(5,jdbc.queryForObject("SELECT count(*) FROM channels WHERE owner_id=?",Integer.class,limited.getId()));
        }
    }
    private User user(){String id="s"+UUID.randomUUID().toString().replace("-","").substring(0,14);User u=new User();u.setUsername(id);u.setPublicId(id);u.setEmail(id+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u);}
    private URI uri(String path){return URI.create("http://127.0.0.1:"+port+path);}
    private HttpRequest request(String token,String path,String method,String body){var builder=HttpRequest.newBuilder(uri(path)).header("Authorization","Bearer "+token);if(body!=null)builder.header("Content-Type","application/json");return builder.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body)).build();}
    private HttpResponse<String> send(HttpClient client,String token,String path,String method,String body)throws Exception{return client.send(request(token,path,method,body),HttpResponse.BodyHandlers.ofString());}
    private long create(HttpClient client,String token,String visibility,String slug)throws Exception{String body="{\"name\":\"Fixture\",\"visibility\":\""+visibility+"\""+(slug==null?"":",\"slug\":\""+slug+"\"")+"}";var response=send(client,token,"/api/channels","POST",body);assertEquals(200,response.statusCode(),response.body());return json.readTree(response.body()).path("id").asLong();}
}
