package com.penx.messenger;

import com.penx.messenger.controller.PresenceController;
import com.penx.messenger.exception.GlobalExceptionHandler;
import com.penx.messenger.service.CurrentUser;
import com.penx.messenger.service.PrivacyService;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PresenceTest {
    @Test void heartbeatRecordsAuthenticatedActor() {
        var user = mock(CurrentUser.class);
        when(user.id()).thenReturn(2L);
        var privacy = mock(PrivacyService.class);
        new PresenceController(user, privacy).heartbeat();
        verify(privacy).recordPresence(eq(2L), any(java.time.Instant.class));
    }

    @Test void malformedBatchParametersAre400NotServerErrors() throws Exception {
        var user = mock(CurrentUser.class);
        when(user.id()).thenReturn(2L);
        var mvc = MockMvcBuilders.standaloneSetup(new PresenceController(user, mock(PrivacyService.class)))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(get("/api/presence/batch")).andExpect(status().isBadRequest());
        for (String ids : new String[]{"", "abc", "2,abc", "9223372036854775808", "2,,3", "-1"}) {
            mvc.perform(get("/api/presence/batch").param("ids", ids)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/presence/not-a-number"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("message").value("Некорректные параметры запроса"));
    }
    @Test void batchMatchesLegacyAndRejectsInvalidIds() throws Exception {
        var user = mock(CurrentUser.class);
        when(user.id()).thenReturn(2L);
        var privacy = mock(PrivacyService.class);
        when(privacy.visibleOwners(eq(2L), anyCollection(), eq(PrivacyService.PRESENCE)))
            .thenReturn(java.util.Set.of(2L));
        when(privacy.lastSeen(anyCollection())).thenReturn(java.util.Map.of(2L, java.time.Instant.now()));
        var controller = new PresenceController(user, privacy);
        var mvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(get("/api/presence/batch").param("ids", "2,3,2"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.2").value(true))
            .andExpect(jsonPath("$.3").value(false))
            .andExpect(header().string("Cache-Control", "private, no-store"));
        mvc.perform(get("/api/presence/2")).andExpect(status().isOk()).andExpect(jsonPath("online").value(true));
        mvc.perform(get("/api/presence/batch").param("ids", "0,2")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/presence/batch").param("ids", java.util.stream.IntStream.rangeClosed(1, 101)
            .mapToObj(Integer::toString).collect(java.util.stream.Collectors.joining(","))))
            .andExpect(status().isBadRequest());
    }
    @Test void batchRequiresIdentity() throws Exception {
        var user = mock(CurrentUser.class);
        when(user.id()).thenThrow(new org.springframework.security.access.AccessDeniedException("denied"));
        var mvc = MockMvcBuilders.standaloneSetup(new PresenceController(user, mock(PrivacyService.class)))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(get("/api/presence/batch").param("ids", "2")).andExpect(status().isForbidden());
    }
}
