package com.penx.messenger;

import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.*;
import com.penx.messenger.dto.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.DynamicPropertyRegistry;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="server.address=127.0.0.1")
@ActiveProfiles("test")
@EnabledIfSystemProperty(named="penx.browser.test",matches="true")
class RealBrowserReconnectTest {
    static final String FIXTURE=UUID.randomUUID().toString();
    @DynamicPropertySource static void isolated(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url",()->"jdbc:h2:mem:penx-ui-"+FIXTURE+";MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
        registry.add("spring.datasource.driver-class-name",()->"org.h2.Driver");
        registry.add("spring.datasource.username",()->"sa"); registry.add("spring.datasource.password",()->"");
        registry.add("spring.jpa.hibernate.ddl-auto",()->"create-drop");
        registry.add("app.files.upload-directory",()->"target/browser-test-uploads/"+FIXTURE);
    }
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired com.penx.messenger.repository.MessageRepository messages;
    @Autowired TokenService tokens;
    @Autowired ObjectMapper json;
    User user(String name) { var u=new User();u.setUsername(name);u.setPublicId(name);u.setEmail(name+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u); }
    String account(User u) throws Exception { return json.writeValueAsString(Map.of("user",Map.of("id",u.getId(),"username",u.getUsername(),"publicId",u.getPublicId()),"token",tokens.create(u))); }
    @Test void browserReconnectRetainsDraftAndRequestIdentity() throws Exception {
        assertTrue(Files.exists(Path.of("../frontend/dist/index.html")),"Build frontend first");
        User a=user("reconnecta"),b=user("reconnectb");
        long chat=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),b.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(chat,a.getId(),"Real API seed"));
        Process child=null;
        try {
            var builder=new ProcessBuilder("node","src/test/browser/real-reconnect.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_CHAT_ID",Long.toString(chat));
            builder.environment().put("PENX_UI_A_JSON",account(a));builder.environment().put("PENX_UI_B_JSON",account(b));
            Path log=Path.of("target/real-browser-reconnect.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(120,TimeUnit.SECONDS),"Browser test timeout; see target/real-browser-reconnect.log");
            assertEquals(0,child.exitValue(),"Browser failed; see target/real-browser-reconnect.log");
            assertTrue(Files.readString(log).contains("REAL_RECONNECT_OK"));
            assertEquals(1L,messages.findByChatIdOrderByCreatedAtAsc(chat).stream().filter(m -> "Reconnect draft".equals(m.getText())).count());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            chats.deleteChat(chat,a.getId(),true);
        }
    }
}
