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

@SpringBootTest @AutoConfigureMockMvc(print = org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint.NONE) @ActiveProfiles("test") @Transactional
class AccountHttpRegressionTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired com.penx.messenger.repository.EmailVerificationCodeRepository codes;
    @Autowired jakarta.persistence.EntityManager entityManager;
    @MockitoBean EmailService mail;
    @Autowired com.penx.messenger.service.TokenService tokens;
    @Autowired com.penx.messenger.service.ChatService chats;
    @Autowired org.springframework.security.crypto.password.PasswordEncoder passwords;

    @Test void publicIdRenamePreservesLoginJwtAndExistingConversation() throws Exception {
        var a = verificationUser("rename_owner"); var b = verificationUser("rename_peer");
        a.setPassword(passwords.encode("synthetic123")); a.setEmailVerified(true); users.saveAndFlush(a);
        String bearer = "Bearer " + tokens.create(a), peer = "Bearer " + tokens.create(b);
        long chat = chats.openPrivateChat(new com.penx.messenger.dto.OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        long message = chats.sendMessage(new com.penx.messenger.dto.SendMessageRequest(chat, a.getId(), "synthetic continuity")).getId();
        mvc.perform(patch("/api/users/" + a.getId() + "/public-id").header("Authorization", bearer)
                .contentType("application/json").content("{\"publicId\":\" Renamed_Owner \"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("publicId").value("renamed_owner"))
            .andExpect(jsonPath("password").doesNotExist());
        entityManager.flush(); entityManager.clear();
        assertEquals("renamed_owner", users.findById(a.getId()).orElseThrow().getPublicId());
        mvc.perform(post("/api/users/login").contentType("application/json")
            .content("{\"publicId\":\"rename_owner\",\"password\":\"synthetic123\"}"))
            .andExpect(status().isNotFound());
        mvc.perform(post("/api/users/login").contentType("application/json")
            .content("{\"publicId\":\"renamed_owner\",\"password\":\"synthetic123\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("user.id").value(a.getId()));
        mvc.perform(get("/api/users/" + a.getId() + "/profile").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("publicId").value("renamed_owner"));
        mvc.perform(get("/api/users/public/renamed_owner").header("Authorization", peer))
            .andExpect(status().isOk()).andExpect(jsonPath("email").isEmpty()).andExpect(jsonPath("password").doesNotExist());
        mvc.perform(get("/api/users/search").header("Authorization", peer).param("requesterId", b.getId().toString()).param("query", "renamed_"))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(a.getId())).andExpect(jsonPath("$[0].email").doesNotExist());
        mvc.perform(get("/api/chats/" + chat + "/messages/page").header("Authorization", peer))
            .andExpect(status().isOk()).andExpect(jsonPath("items[0].id").value(message))
            .andExpect(jsonPath("items[0].sender.publicId").value("renamed_owner"));
        assertEquals(chat, chats.openPrivateChat(new com.penx.messenger.dto.OpenPrivateChatRequest(b.getId(), "renamed_owner")).getId());
    }

    @Test void publicIdRejectedUpdatesPreserveBothAccounts() throws Exception {
        var a = verificationUser("guard_owner"); var b = verificationUser("guard_peer");
        String path = "/api/users/" + a.getId() + "/public-id", bearer = "Bearer " + tokens.create(a);
        mvc.perform(patch(path).contentType("application/json").content("{\"publicId\":\"attempt\"}"))
            .andExpect(status().isUnauthorized());
        mvc.perform(patch(path).header("Authorization", "Bearer " + tokens.create(b)).contentType("application/json")
            .content("{\"publicId\":\"attempt\"}")).andExpect(status().isForbidden());
        for (String body : java.util.List.of("{}", "{\"publicId\":null}", "{\"publicId\":\" \"}", "{\"publicId\":\"!!!\"}")) {
            mvc.perform(patch(path).header("Authorization", bearer).contentType("application/json").content(body))
                .andExpect(status().isBadRequest());
        }
        for (String id : java.util.List.of("guard_peer", "guard_owner")) {
            mvc.perform(patch(path).header("Authorization", bearer).contentType("application/json")
                .content(json.writeValueAsString(java.util.Map.of("publicId", id))))
                .andExpect(status().isConflict());
        }
        entityManager.flush(); entityManager.clear();
        assertEquals("guard_owner", users.findById(a.getId()).orElseThrow().getPublicId());
        assertEquals("guard_peer", users.findById(b.getId()).orElseThrow().getPublicId());
        verifyNoInteractions(mail);
    }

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

    @Test void rejectsUnsupportedRegistrationBeforeSendingMail() throws Exception {
        mvc.perform(post("/api/users/register").contentType("application/json")
            .content("{\"username\":\"Temporary\",\"email\":\"candidate@gmail.com.example\",\"password\":\"original123\"}"))
            .andExpect(status().isBadRequest());
        verifyNoInteractions(mail);
        assertFalse(users.existsByEmail("candidate@gmail.com.example"));
    }

    @Test void registrationAcceptsOnlyTheConfiguredMailProviderDomains() throws Exception {
        var acceptedDomains = java.util.List.of("gmail.com", "googlemail.com", "yandex.ru", "yandex.com", "ya.ru",
            "outlook.com", "outlook.ru", "hotmail.com", "live.com", "msn.com", "mail.ru", "inbox.ru", "list.ru", "bk.ru");
        for (int index = 0; index < acceptedDomains.size(); index++) {
            String email = "provider" + index + "@" + acceptedDomains.get(index);
            mvc.perform(post("/api/users/register").contentType("application/json")
                    .content(json.writeValueAsString(java.util.Map.of("username", "Provider " + index,
                        "email", email, "password", "synthetic123"))))
                .andExpect(status().isOk()).andExpect(jsonPath("email").value(email));
            assertTrue(users.existsByEmail(email));
        }

        for (String email : java.util.List.of("blocked@gmail.com.example", "blocked@yandex.ru.example",
                "blocked@icloud.com", "blocked@proton.me", "blocked@example.test")) {
            mvc.perform(post("/api/users/register").contentType("application/json")
                    .content(json.writeValueAsString(java.util.Map.of("username", "Blocked " + email.hashCode(),
                        "email", email, "password", "synthetic123"))))
                .andExpect(status().isBadRequest());
            assertFalse(users.existsByEmail(email));
        }

        var delivered = ArgumentCaptor.forClass(String.class);
        verify(mail, times(acceptedDomains.size())).sendVerificationCode(delivered.capture(), anyString());
        assertEquals(acceptedDomains.stream().map(domain -> "provider" + acceptedDomains.indexOf(domain) + "@" + domain).toList(),
            delivered.getAllValues());
    }

    @Test void verifiedAccountCanLoginUpdateProfileAndChangePassword() throws Exception {
        var registration = mvc.perform(post("/api/users/register").contentType("application/json")
            .content("{\"username\":\"Synthetic Account\",\"publicId\":\"accountregression\",\"email\":\"account@gmail.com\",\"password\":\"original123\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("password").doesNotExist()).andReturn();
        long id = json.readTree(registration.getResponse().getContentAsString()).get("id").asLong();
        assertNotEquals("original123", users.findById(id).orElseThrow().getPassword());
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).sendVerificationCode(eq("account@gmail.com"), code.capture());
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

    @Test void validLeapBirthDateSavesButFutureAndImpossibleDatesLeavePreviousValue() throws Exception {
        var owner = verificationUser("birthdate_validation");
        owner.setBirthDate(java.time.LocalDate.of(2000, 2, 29));
        users.saveAndFlush(owner);
        String bearer = "Bearer " + tokens.create(owner);
        String endpoint = "/api/users/" + owner.getId() + "/profile";
        java.util.function.Function<String, String> body = birthDate ->
            "{\"username\":\"Birthday Owner\",\"publicId\":\"birthdate_validation\","
                + "\"bio\":\"Synthetic biography\",\"birthDate\":\"" + birthDate + "\",\"avatarUrl\":null}";

        mvc.perform(patch(endpoint).header("Authorization", bearer).contentType("application/json")
                .content(body.apply("2024-02-29")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.birthDate").value("2024-02-29"));
        assertEquals(java.time.LocalDate.of(2024, 2, 29), users.findById(owner.getId()).orElseThrow().getBirthDate());

        mvc.perform(patch(endpoint).header("Authorization", bearer).contentType("application/json")
                .content(body.apply(java.time.LocalDate.now().plusDays(1).toString())))
            .andExpect(status().isBadRequest());
        assertEquals(java.time.LocalDate.of(2024, 2, 29), users.findById(owner.getId()).orElseThrow().getBirthDate());

        mvc.perform(patch(endpoint).header("Authorization", bearer).contentType("application/json")
                .content(body.apply("2025-02-29")))
            .andExpect(status().isBadRequest());
        assertEquals(java.time.LocalDate.of(2024, 2, 29), users.findById(owner.getId()).orElseThrow().getBirthDate());
    }

    private org.springframework.test.web.servlet.ResultActions login(String password) throws Exception {
        return mvc.perform(post("/api/users/login").contentType("application/json")
            .content(json.writeValueAsString(java.util.Map.of("publicId", "accountregression", "password", password))));
    }
}
