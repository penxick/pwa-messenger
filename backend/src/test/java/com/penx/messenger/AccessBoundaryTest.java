package com.penx.messenger;

import com.penx.messenger.controller.UserController;
import com.penx.messenger.entity.User;
import com.penx.messenger.exception.GlobalExceptionHandler;
import com.penx.messenger.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AccessBoundaryTest {
    @Test void publicLookupDoesNotDiscloseEmail() throws Exception {
        UserService users = mock(UserService.class);
        User user = new User(); user.setId(2L); user.setPublicId("peer");
        user.setUsername("Peer"); user.setEmail("private@example.invalid");
        when(users.getUserByPublicId("peer")).thenReturn(user);
        MockMvc mvc = mvc(users, mock(CurrentUser.class));
        mvc.perform(get("/api/users/public/peer")).andExpect(status().isOk())
            .andExpect(jsonPath("publicId").value("peer"))
            .andExpect(jsonPath("email").doesNotExist());
    }
    @Test void deniedOwnProfileIs403AndNeverQueriesUser() throws Exception {
        UserService users = mock(UserService.class);
        CurrentUser current = mock(CurrentUser.class);
        doThrow(new AccessDeniedException("private details")).when(current).require(2L);
        mvc(users, current).perform(get("/api/users/2/profile"))
            .andExpect(status().isForbidden()).andExpect(jsonPath("message").value("Нет доступа"));
        verifyNoInteractions(users);
    }
    private MockMvc mvc(UserService users, CurrentUser current) {
        return MockMvcBuilders.standaloneSetup(new UserController(users, mock(TokenService.class), current))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
    }
}
