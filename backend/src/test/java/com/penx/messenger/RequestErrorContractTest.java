package com.penx.messenger;

import com.penx.messenger.entity.User;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class RequestErrorContractTest {
    @Autowired MockMvc mvc;
    @Autowired TokenService tokens;

    @Test void missingUploadFileIs400AfterAuthentication() throws Exception {
        String endpoint = "/api/chats/1/attachments";
        mvc.perform(multipart(endpoint).param("senderId", "777777"))
            .andExpect(status().isUnauthorized());
        mvc.perform(multipart(endpoint).param("senderId", "777777").header("Authorization", "Bearer malformed"))
            .andExpect(status().isUnauthorized());
        mvc.perform(multipart(endpoint).param("senderId", "777777").header("Authorization", bearer()))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("status").value(400));
        var wrongPart = new org.springframework.mock.web.MockMultipartFile("other", "synthetic.txt", "text/plain", new byte[]{1});
        mvc.perform(multipart(endpoint).file(wrongPart).param("senderId", "777777").header("Authorization", bearer()))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("status").value(400));
    }

    @Test void uploadParameterAndContentTypeErrorsKeepExistingClientStatuses() throws Exception {
        String endpoint = "/api/chats/1/attachments";
        var file = new org.springframework.mock.web.MockMultipartFile("file", "synthetic.txt", "text/plain", new byte[]{1});
        mvc.perform(multipart(endpoint).file(file).header("Authorization", bearer()))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("status").value(400));
        mvc.perform(post(endpoint).header("Authorization", bearer()).contentType("application/json").content("{}"))
            .andExpect(status().isUnsupportedMediaType()).andExpect(jsonPath("status").value(415));
    }

    @Test void unsupportedMethodPreservesAllowBehindAuthentication() throws Exception {
        mvc.perform(get("/api/users/login")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/users/login").header("Authorization", bearer()))
            .andExpect(status().isMethodNotAllowed())
            .andExpect(header().string("Allow", "POST"))
            .andExpect(jsonPath("status").value(405))
            .andExpect(jsonPath("error").value("Method Not Allowed"))
            .andExpect(jsonPath("timestamp").exists());
    }

    @Test void unsupportedRequestContentTypeIsClientError() throws Exception {
        mvc.perform(post("/api/users/login").contentType("text/plain").content("synthetic"))
            .andExpect(status().isUnsupportedMediaType())
            .andExpect(header().exists("Accept"))
            .andExpect(jsonPath("status").value(415))
            .andExpect(jsonPath("error").value("Unsupported Media Type"));
    }

    @Test void missingRoutePreserves404BehindAuthentication() throws Exception {
        String path = "/api/users/nonexistent/synthetic-route";
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(get(path).header("Authorization", bearer()))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("status").value(404))
            .andExpect(jsonPath("error").value("Not Found"));
    }

    @Test void unexpectedControllerFailureRemainsGeneric500() throws Exception {
        var users = org.mockito.Mockito.mock(com.penx.messenger.service.UserService.class);
        org.mockito.Mockito.when(users.getUserById(42L))
            .thenThrow(new IllegalStateException("synthetic internal detail"));
        var isolated = org.springframework.test.web.servlet.setup.MockMvcBuilders
            .standaloneSetup(new com.penx.messenger.controller.UserController(users,
                org.mockito.Mockito.mock(TokenService.class),
                org.mockito.Mockito.mock(com.penx.messenger.service.CurrentUser.class),
                org.mockito.Mockito.mock(com.penx.messenger.service.PrivacyService.class)))
            .setControllerAdvice(new com.penx.messenger.exception.GlobalExceptionHandler()).build();
        isolated.perform(get("/api/users/42/public-profile"))
            .andExpect(status().isInternalServerError())
            .andExpect(jsonPath("status").value(500))
            .andExpect(jsonPath("message").value("Внутренняя ошибка сервера"));
    }

    @Test void missingSenderIdentityIs400WhileSpoofedIdentityRemains403() throws Exception {
        for (String body : java.util.List.of("{\"chatId\":1,\"text\":\"synthetic\"}",
                "{\"chatId\":1,\"senderId\":null,\"text\":\"synthetic\"}")) {
            mvc.perform(post("/api/chats/messages").contentType("application/json").content(body))
                .andExpect(status().isUnauthorized());
            mvc.perform(post("/api/chats/messages").header("Authorization", bearer())
                    .contentType("application/json").content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("status").value(400));
        }
        mvc.perform(post("/api/chats/messages").header("Authorization", bearer())
                .contentType("application/json").content("{\"chatId\":1,\"senderId\":1,\"text\":\"synthetic\"}"))
            .andExpect(status().isForbidden());
    }

    @Test void missingOrSpoofedOpenIdentityKeepsExisting403() throws Exception {
        for (String body : java.util.List.of("{\"targetUserPublicId\":\"synthetic\"}",
                "{\"currentUserId\":null,\"targetUserPublicId\":\"synthetic\"}")) {
            mvc.perform(post("/api/chats/private/open").header("Authorization", bearer())
                    .contentType("application/json").content(body))
                .andExpect(status().isForbidden()).andExpect(jsonPath("status").value(403));
        }
        mvc.perform(post("/api/chats/private/open").header("Authorization", bearer())
                .contentType("application/json").content("{\"currentUserId\":1,\"targetUserPublicId\":\"synthetic\"}"))
            .andExpect(status().isForbidden());
    }

    private String bearer() {
        var user = new User();
        user.setId(777777L);
        return "Bearer " + tokens.create(user);
    }
}
