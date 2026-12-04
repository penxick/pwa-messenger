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
class RealBrowserHttpTest {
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
    @Autowired com.penx.messenger.repository.ChatRepository chatRows;
    @Autowired TokenService tokens;
    @Autowired ObjectMapper json;
    @Autowired javax.sql.DataSource datasource;
    User user(String name) { var u=new User();u.setUsername(name);u.setPublicId(name);u.setEmail(name+"@test.invalid");u.setPassword("synthetic");return users.saveAndFlush(u); }
    String account(User u) throws Exception { return json.writeValueAsString(Map.of("user",Map.of("id",u.getId(),"username",u.getUsername(),"publicId",u.getPublicId()),"token",tokens.create(u))); }
    @Test @EnabledIfSystemProperty(named="penx.delivery.measure",matches="true")
    void measureNaturalPollingDelivery() throws Exception {
        User a=user("deliverya"),b=user("deliveryb");
        long chat=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),b.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(chat,a.getId(),"Delivery seed"));
        Process child=null;
        try {
            var builder=new ProcessBuilder("node","src/test/browser/delivery-measurement.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON",account(a));builder.environment().put("PENX_UI_B_JSON",account(b));
            builder.environment().put("PENX_UI_CHAT_ID",Long.toString(chat));
            builder.environment().put("PENX_MEASURE_JAVA",System.getProperty("java.runtime.version"));
            try(var connection=datasource.getConnection()) {
                builder.environment().put("PENX_MEASURE_DATABASE",connection.getMetaData().getDatabaseProductName());
                builder.environment().put("PENX_MEASURE_DATABASE_VERSION",connection.getMetaData().getDatabaseProductVersion());
            }
            Path log=Path.of("target/delivery-measurement.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(300,TimeUnit.SECONDS),"Delivery measurement timeout; see target/delivery-measurement.log");
            assertEquals(0,child.exitValue(),"Delivery measurement failed; see target/delivery-measurement.log");
            assertTrue(Files.readString(log).contains("DELIVERY_MEASUREMENT_OK"));
            var saved=messages.findByChatIdOrderByCreatedAtAsc(chat);
            assertEquals(33,saved.size());assertEquals(33,saved.stream().map(message->message.getText()).distinct().count());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            chats.deleteChat(chat,a.getId(),true);users.deleteById(a.getId());users.deleteById(b.getId());
        }
    }
    @Test @EnabledIfSystemProperty(named="penx.list.measure",matches="true")
    void measureRealBrowserColdAndWarmList() throws Exception {
        User owner=user("timingowner");
        var peers=new ArrayList<User>();var ids=new ArrayList<Long>();
        Process child=null;
        try {
            for(int i=0;i<12;i++) {
                var peer=user(String.format(java.util.Locale.ROOT,"timingpeer%02d",i));peers.add(peer);
                long id=chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(),peer.getPublicId())).getId();ids.add(id);
                chats.sendMessage(new SendMessageRequest(id,peer.getId(),"List timing fixture "+i));
            }
            Collections.reverse(ids);
            var builder=new ProcessBuilder("node","src/test/browser/list-measurement.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON",account(owner));
            builder.environment().put("PENX_LIST_IDS",json.writeValueAsString(ids));
            builder.environment().put("PENX_MEASURE_JAVA",System.getProperty("java.runtime.version"));
            try(var connection=datasource.getConnection()) {
                builder.environment().put("PENX_MEASURE_DATABASE",connection.getMetaData().getDatabaseProductName());
                builder.environment().put("PENX_MEASURE_DATABASE_VERSION",connection.getMetaData().getDatabaseProductVersion());
            }
            Path log=Path.of("target/browser-list-measurement.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(240,TimeUnit.SECONDS),"List measurement timeout; see target/browser-list-measurement.log");
            assertEquals(0,child.exitValue(),"List measurement failed; see target/browser-list-measurement.log");
            assertTrue(Files.readString(log).contains("BROWSER_LIST_MEASUREMENT_OK"));
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            for(long id:ids) chats.deleteChat(id,owner.getId(),true);
            for(var peer:peers) users.deleteById(peer.getId());users.deleteById(owner.getId());
        }
    }
    @Test void realPinOrderLimitAndSlotReusePersist() throws Exception {
        User owner=user("pinowner");
        var peers=new ArrayList<User>(); var ids=new ArrayList<Long>();
        Process child=null;
        try {
            for(int i=0;i<11;i++) {
                User peer=user(String.format(java.util.Locale.ROOT,"pinpeer%02d",i)); peers.add(peer);
                long id=chats.openPrivateChat(new OpenPrivateChatRequest(owner.getId(),peer.getPublicId())).getId();ids.add(id);
                chats.sendMessage(new SendMessageRequest(id,peer.getId(),"Pin fixture "+i));
                if(i<9) chats.setPinned(id,owner.getId(),true);
            }
            var builder=new ProcessBuilder("node","src/test/browser/pins.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON",account(owner));
            builder.environment().put("PENX_PIN_IDS",json.writeValueAsString(ids));
            Path log=Path.of("target/real-pins.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(120,TimeUnit.SECONDS),"Pin timeout; see target/real-pins.log");
            assertEquals(0,child.exitValue(),"Pin failed; see target/real-pins.log");
            assertTrue(Files.readString(log).contains("REAL_PINS_OK"));
            var expected=new ArrayList<>(ids.subList(1,11)); expected.add(ids.getFirst());
            assertEquals(expected,chats.getUserChats(owner.getId()).stream().map(UserChatResponse::getChatId).toList());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            for(long id:ids) chats.deleteChat(id,owner.getId(),true);
            for(var peer:peers) users.deleteById(peer.getId()); users.deleteById(owner.getId());
        }
    }
    @Test void realLoginLogoutAndAccountSwitchKeepHistoryIsolated() throws Exception {
        User a=user("logina"), b=user("loginb"), peer=user("loginpeer");
        var encoder=new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder();
        for(var u:List.of(a,b)){u.setPassword(encoder.encode("SyntheticLogin123"));u.setEmailVerified(true);users.saveAndFlush(u);}
        long first=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),peer.getPublicId())).getId();
        long second=chats.openPrivateChat(new OpenPrivateChatRequest(b.getId(),peer.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(first,a.getId(),"Private login A history"));
        chats.sendMessage(new SendMessageRequest(second,b.getId(),"Private login B history"));
        Process child=null;
        try {
            var builder=new ProcessBuilder("node","src/test/browser/login.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_LOGIN_JSON",json.writeValueAsString(Map.of("a",a.getId(),"b",b.getId(),"first",first,"second",second,"password","SyntheticLogin123")));
            Path log=Path.of("target/real-login.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(120,TimeUnit.SECONDS),"Login timeout; see target/real-login.log");
            assertEquals(0,child.exitValue(),"Login failed; see target/real-login.log");
            assertTrue(Files.readString(log).contains("REAL_LOGIN_OK"));
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            chats.deleteChat(first,a.getId(),true); chats.deleteChat(second,b.getId(),true);
            users.deleteById(a.getId());users.deleteById(b.getId());users.deleteById(peer.getId());
        }
    }
    @Test void realProfileEditsPersistAndPublicViewProtectsEmail() throws Exception {
        User a=user("profilea"), b=user("profileb");
        Process child=null;
        try {
            var builder=new ProcessBuilder("node","src/test/browser/profile.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON",account(a));
            builder.environment().put("PENX_UI_B_JSON",account(b));
            Path log=Path.of("target/real-profile.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(120,TimeUnit.SECONDS),"Profile timeout; see target/real-profile.log");
            assertEquals(0,child.exitValue(),"Profile failed; see target/real-profile.log");
            assertTrue(Files.readString(log).contains("REAL_PROFILE_OK"));
            var saved=users.findById(a.getId()).orElseThrow();
            assertEquals("Profile updated",saved.getUsername());
            assertEquals("profile_updated",saved.getPublicId());
            assertEquals("Synthetic profile biography",saved.getBio());
            assertEquals(java.time.LocalDate.of(1999,2,3),saved.getBirthDate());
            assertEquals("profilea@test.invalid",saved.getEmail());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            users.deleteById(a.getId()); users.deleteById(b.getId());
        }
    }
    @Test void realMaterialsCategoriesPaginateAndRespectClear() throws Exception {
        assertTrue(Files.exists(Path.of("../frontend/dist/index.html")), "Build frontend first");
        User a=user("materialsa"), b=user("materialsb");
        long chat=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),b.getPublicId())).getId();
        Process child=null;
        try {
            byte[] png=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=");
            var image=chats.uploadAttachment(chat,a.getId(),new org.springframework.mock.web.MockMultipartFile("file","catalog-image.png","image/png",png)).getAttachments().getFirst();
            var format=new javax.sound.sampled.AudioFormat(8000,16,1,true,false);
            byte[] pcm=new byte[16000];
            var wave=new java.io.ByteArrayOutputStream();
            try(var audio=new javax.sound.sampled.AudioInputStream(new java.io.ByteArrayInputStream(pcm),format,pcm.length/2)) {
                javax.sound.sampled.AudioSystem.write(audio,javax.sound.sampled.AudioFileFormat.Type.WAVE,wave);
            }
            var voice=chats.uploadAttachment(chat,a.getId(),new org.springframework.mock.web.MockMultipartFile("file","catalog-voice.wav","audio/wav",wave.toByteArray())).getAttachments().getFirst();
            String firstFile=null;
            for(int i=0;i<51;i++) {
                var file=chats.uploadAttachment(chat,a.getId(),new org.springframework.mock.web.MockMultipartFile("file",String.format(java.util.Locale.ROOT,"catalog-file-%02d.txt",i),"text/plain",("file fixture "+i).getBytes(java.nio.charset.StandardCharsets.UTF_8))).getAttachments().getFirst();
                if(i==0) firstFile=file.getUrl();
            }
            for(int i=0;i<51;i++) chats.sendMessage(new SendMessageRequest(chat,a.getId(),String.format(java.util.Locale.ROOT,"https://example.invalid/material/%02d",i)));
            var builder=new ProcessBuilder("node","src/test/browser/materials.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_CHAT_ID",Long.toString(chat));
            builder.environment().put("PENX_UI_A_JSON",account(a)); builder.environment().put("PENX_UI_B_JSON",account(b));
            builder.environment().put("PENX_MATERIALS_JSON",json.writeValueAsString(Map.of("imageUrl",image.getUrl(),"voiceUrl",voice.getUrl(),"fileUrl",firstFile)));
            Path log=Path.of("target/real-materials.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(150,TimeUnit.SECONDS),"Materials timeout; see target/real-materials.log");
            assertEquals(0,child.exitValue(),"Materials failed; see target/real-materials.log");
            assertTrue(Files.readString(log).contains("REAL_MATERIALS_OK"));
            assertEquals(0,chats.getMessagePage(chat,a.getId(),null,null,100,"files").items().size());
            assertEquals(51,chats.getMessagePage(chat,b.getId(),null,null,100,"files").items().size());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            chats.deleteChat(chat,a.getId(),true);
        }
    }
    @Test void realClientsPreserveChatLifecycleAndControls() throws Exception {
        assertTrue(Files.exists(Path.of("../frontend/dist/index.html")), "Build frontend first");
        User a=user("lifecyclea"), b=user("lifecycleb");
        Process child=null;
        try {
            var builder=new ProcessBuilder("node", "src/test/browser/chat-lifecycle.mjs");
            builder.environment().put("PENX_UI_URL", "http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_A_JSON", account(a));
            builder.environment().put("PENX_UI_B_JSON", account(b));
            Path log=Path.of("target/real-chat-lifecycle.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(150,TimeUnit.SECONDS), "Lifecycle timeout; see target/real-chat-lifecycle.log");
            assertEquals(0,child.exitValue(), "Lifecycle failed; see target/real-chat-lifecycle.log");
            var match=java.util.regex.Pattern.compile("REAL_LIFECYCLE_OK initial=(\\d+) recreated=(\\d+)").matcher(Files.readString(log));
            assertTrue(match.find(), "Missing lifecycle completion marker");
            long initial=Long.parseLong(match.group(1)), recreated=Long.parseLong(match.group(2));
            assertNotEquals(initial,recreated); assertFalse(chatRows.existsById(initial)); assertTrue(chatRows.existsById(recreated));
            var saved=messages.findByChatIdOrderByCreatedAtAsc(recreated);
            assertEquals(1,saved.size()); assertEquals("Lifecycle recreated message",saved.getFirst().getText());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            long remaining=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),b.getPublicId())).getId();
            chats.deleteChat(remaining,a.getId(),true);
        }
    }
    @Test void browserUsesRealAuthenticatedApiAndEncryptedFiles() throws Exception {
        assertTrue(Files.exists(Path.of("../frontend/dist/index.html")),"Build frontend first");
        User a=user("browsera"),b=user("browserb");
        long chat=chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(),b.getPublicId())).getId();
        chats.sendMessage(new SendMessageRequest(chat,a.getId(),"Real API seed"));
        Process child=null;
        try {
            var builder=new ProcessBuilder("node","src/test/browser/real-api.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_UI_CHAT_ID",Long.toString(chat));
            builder.environment().put("PENX_UI_A_JSON",account(a));builder.environment().put("PENX_UI_B_JSON",account(b));
            Path log=Path.of("target/real-browser-http.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(90,TimeUnit.SECONDS),"Browser test timeout; see target/real-browser-http.log");
            assertEquals(0,child.exitValue(),"Browser failed; see target/real-browser-http.log");
            assertTrue(Files.readString(log).contains("REAL_BROWSER_OK"));
            assertEquals(1L,messages.findByChatIdOrderByCreatedAtAsc(chat).stream()
                .filter(message -> "Real API delivery".equals(message.getText())).count());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            chats.deleteChat(chat,a.getId(),true);
        }
    }
}
