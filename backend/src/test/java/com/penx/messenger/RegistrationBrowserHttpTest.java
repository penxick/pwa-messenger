package com.penx.messenger;

import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.EmailService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import java.nio.file.*;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="server.address=127.0.0.1")
@ActiveProfiles("test")
@EnabledIfSystemProperty(named="penx.browser.test",matches="true")
class RegistrationBrowserHttpTest {
    static final String FIXTURE=UUID.randomUUID().toString();
    @DynamicPropertySource static void isolated(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url",()->"jdbc:h2:mem:penx-register-"+FIXTURE+";MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
        registry.add("spring.datasource.driver-class-name",()->"org.h2.Driver");
        registry.add("spring.datasource.username",()->"sa");registry.add("spring.datasource.password",()->"");
        registry.add("spring.jpa.hibernate.ddl-auto",()->"create-drop");
        registry.add("app.files.upload-directory",()->"target/registration-test-uploads/"+FIXTURE);
    }
    @LocalServerPort int port;
    @Autowired UserRepository users;
    @MockitoBean EmailService mail;
    @Test void registrationVerificationAndFirstLoginUseRealApi() throws Exception {
        assertTrue(Files.exists(Path.of("../frontend/dist/index.html")),"Build frontend first");
        Path code=Path.of("target/registration-code-"+FIXTURE+".txt").toAbsolutePath();
        Process child=null;
        try {
            doAnswer(call->{Files.writeString(code,call.getArgument(1,String.class));return null;})
                .when(mail).sendVerificationCode(eq("registrationui@test.invalid"),anyString());
            var builder=new ProcessBuilder("node","src/test/browser/registration.mjs");
            builder.environment().put("PENX_UI_URL","http://127.0.0.1:"+port);
            builder.environment().put("PENX_REGISTRATION_CODE_FILE",code.toString());
            Path log=Path.of("target/real-registration.log");
            child=builder.redirectErrorStream(true).redirectOutput(log.toFile()).start();
            assertTrue(child.waitFor(120,TimeUnit.SECONDS),"Registration timeout; see target/real-registration.log");
            assertEquals(0,child.exitValue(),"Registration failed; see target/real-registration.log");
            assertTrue(Files.readString(log).contains("REAL_REGISTRATION_OK"));
            var saved=users.findByPublicId("registrationui").orElseThrow();
            assertTrue(saved.isEmailVerified()); assertEquals("Registration UI",saved.getUsername());
            assertEquals("registrationui@test.invalid",saved.getEmail());
            assertTrue(new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder().matches("SyntheticRegister123",saved.getPassword()));
            verify(mail).sendVerificationCode(eq("registrationui@test.invalid"),anyString());
        } finally {
            if(child!=null&&child.isAlive()){child.descendants().forEach(ProcessHandle::destroyForcibly);child.destroyForcibly();}
            Files.deleteIfExists(code);
        }
    }
}
