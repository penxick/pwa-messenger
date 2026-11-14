package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.EmailService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import org.mockito.ArgumentCaptor;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest @AutoConfigureMockMvc @ActiveProfiles("test") @Transactional
class AccountHttpRegressionTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired com.penx.messenger.repository.EmailVerificationCodeRepository codes;
    @Autowired jakarta.persistence.EntityManager entityManager;
    @MockitoBean EmailService mail;

    @Test void expiredCodeRequiresResendAndReplacementCanOnlyBeConsumedOnce() throws Exception {
        var user = verificationUser("expired_boundary");
        var expired = verificationCode(user, "00000", java.time.LocalDateTime.now().minusMinutes(1));
        verifyCode(user.getId(), "00000").andExpect(status().isBadRequest())
            .andExpect(jsonPath("message").value("Срок действия кода истёк"));
        entityManager.flush(); entityManager.clear();
        assertFalse(users.findById(user.getId()).orElseThrow().isEmailVerified());
        assertFalse(codes.findById(expired.getId()).orElseThrow().isUsed());

        mvc.perform(post("/api/email/resend").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("userId", user.getId()))))
            .andExpect(status().isOk());
        var delivered = ArgumentCaptor.forClass(String.class);
        verify(mail).sendVerificationCode(eq(user.getEmail()), delivered.capture());
        assertTrue(delivered.getValue().matches("[1-9][0-9]{4}"));
        entityManager.flush(); entityManager.clear();
        assertTrue(codes.findById(expired.getId()).orElseThrow().isUsed());
        var active = codes.findByUserIdAndUsedFalse(user.getId());
        assertEquals(1, active.size());
        assertEquals(delivered.getValue(), active.getFirst().getCode());
        assertTrue(active.getFirst().getExpiresAt().isAfter(java.time.LocalDateTime.now()));

        verifyCode(user.getId(), "00000").andExpect(status().isBadRequest());
        verifyCode(user.getId(), " " + delivered.getValue() + " ").andExpect(status().isOk());
        verifyCode(user.getId(), delivered.getValue()).andExpect(status().isBadRequest());
        mvc.perform(post("/api/email/resend").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("userId", user.getId()))))
            .andExpect(status().isBadRequest());
        entityManager.flush(); entityManager.clear();
        assertTrue(users.findById(user.getId()).orElseThrow().isEmailVerified());
        assertTrue(codes.findByUserIdAndUsedFalse(user.getId()).isEmpty());
        verifyNoMoreInteractions(mail);
    }

    @Test void invalidVerificationAndResendInputsDoNotConsumeAnotherUsersCode() throws Exception {
        var user = verificationUser("invalid_boundary");
        var code = verificationCode(user, "01234", java.time.LocalDateTime.now().plusMinutes(5));
        verifyCode(user.getId(), "99999").andExpect(status().isBadRequest());
        verifyCode(user.getId(), " ").andExpect(status().isBadRequest());
        verifyCode(Long.MAX_VALUE, "01234").andExpect(status().isNotFound());
        mvc.perform(post("/api/email/verify").contentType("application/json").content("{\"code\":\"01234\"}"))
            .andExpect(status().isBadRequest());
        mvc.perform(post("/api/email/verify").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("userId", user.getId()))))
            .andExpect(status().isBadRequest());
        mvc.perform(post("/api/email/resend").contentType("application/json").content("{}"))
            .andExpect(status().isBadRequest());
        mvc.perform(post("/api/email/resend").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("userId", Long.MAX_VALUE))))
            .andExpect(status().isNotFound());
        entityManager.flush(); entityManager.clear();
        assertFalse(users.findById(user.getId()).orElseThrow().isEmailVerified());
        assertFalse(codes.findById(code.getId()).orElseThrow().isUsed());
        assertEquals(1, codes.findByUserIdAndUsedFalse(user.getId()).size());
        verifyNoInteractions(mail);
    }

    private com.penx.messenger.entity.User verificationUser(String name) {
        var user = new com.penx.messenger.entity.User();
        user.setUsername(name); user.setPublicId(name); user.setEmail(name + "@test.invalid");
        user.setPassword("synthetic-not-for-login");
        return users.saveAndFlush(user);
    }

    private com.penx.messenger.entity.EmailVerificationCode verificationCode(
            com.penx.messenger.entity.User user, String value, java.time.LocalDateTime expiresAt) {
        var code = new com.penx.messenger.entity.EmailVerificationCode();
        code.setUser(user); code.setCode(value); code.setExpiresAt(expiresAt);
        return codes.saveAndFlush(code);
    }

    private org.springframework.test.web.servlet.ResultActions verifyCode(Long userId, String code) throws Exception {
        return mvc.perform(post("/api/email/verify").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("userId", userId, "code", code))));
    }

    @Test void verifiedAccountCanLoginUpdateProfileAndChangePassword() throws Exception {
        var registration = mvc.perform(post("/api/users/register").contentType("application/json")
            .content("{\"username\":\"Synthetic Account\",\"publicId\":\"accountregression\",\"email\":\"account@test.invalid\",\"password\":\"original123\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("password").doesNotExist()).andReturn();
        long id = json.readTree(registration.getResponse().getContentAsString()).get("id").asLong();
        assertNotEquals("original123", users.findById(id).orElseThrow().getPassword());
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).sendVerificationCode(eq("account@test.invalid"), code.capture());
        login("wrong123").andExpect(status().isBadRequest()).andExpect(jsonPath("email").doesNotExist());
        login("original123").andExpect(status().isForbidden()).andExpect(jsonPath("code").value("EMAIL_NOT_VERIFIED"));
        String verifyBody = json.writeValueAsString(java.util.Map.of("userId", id, "code", code.getValue()));
        mvc.perform(post("/api/email/verify").contentType("application/json").content(verifyBody)).andExpect(status().isOk());
        mvc.perform(post("/api/email/verify").contentType("application/json").content(verifyBody)).andExpect(status().isBadRequest());
        var signedIn = login("original123").andExpect(status().isOk()).andExpect(jsonPath("user.password").doesNotExist()).andReturn();
        String bearer = "Bearer " + json.readTree(signedIn.getResponse().getContentAsString()).get("token").asText();
        mvc.perform(get("/api/users/" + id + "/profile")).andExpect(status().isUnauthorized());
        mvc.perform(patch("/api/users/" + id + "/profile").header("Authorization", bearer).contentType("application/json")
            .content("{\"username\":\"Updated Synthetic\",\"publicId\":\"accountregression\",\"bio\":\"Synthetic biography\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("username").value("Updated Synthetic"));
        mvc.perform(get("/api/users/" + id + "/profile").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("bio").value("Synthetic biography"));
        mvc.perform(get("/api/users/" + id + "/public-profile").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("email").isEmpty());
        mvc.perform(patch("/api/users/" + id + "/password").header("Authorization", bearer).contentType("application/json")
            .content("{\"oldPassword\":\"original123\",\"newPassword\":\"replacement123\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("password").doesNotExist());
        login("original123").andExpect(status().isBadRequest());
        login("replacement123").andExpect(status().isOk());
    }
    private org.springframework.test.web.servlet.ResultActions login(String password) throws Exception {
        return mvc.perform(post("/api/users/login").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("publicId", "accountregression", "password", password))));
    }
}
