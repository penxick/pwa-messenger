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
    @Test void avatarPreviewShrinksRasterWhileDefaultKeepsOriginal() throws Exception {
        var raster = new java.awt.image.BufferedImage(1600, 800, java.awt.image.BufferedImage.TYPE_INT_RGB);
        var graphics = raster.createGraphics();
        try { graphics.setColor(java.awt.Color.BLUE); graphics.fillRect(0, 0, 1600, 800); }
        finally { graphics.dispose(); }
        var output = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(raster, "png", output);
        byte[] original = output.toByteArray();
        var user = new User();
        user.setId(2L);
        user.setAvatarUrl("data:image/png;base64," + java.util.Base64.getEncoder().encodeToString(original));
        var users = mock(UserService.class); when(users.getUserById(2L)).thenReturn(user);
        var mvc = mvc(users, mock(CurrentUser.class));
        mvc.perform(get("/api/users/2/avatar")).andExpect(status().isOk()).andExpect(content().bytes(original));
        byte[] preview = mvc.perform(get("/api/users/2/avatar").param("preview", "true"))
            .andExpect(status().isOk()).andExpect(content().contentType("image/png"))
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andExpect(header().string("X-Content-Type-Options", "nosniff")).andReturn().getResponse().getContentAsByteArray();
        var decoded = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(preview));
        org.junit.jupiter.api.Assertions.assertEquals(320, decoded.getWidth());
        org.junit.jupiter.api.Assertions.assertEquals(160, decoded.getHeight());
        org.junit.jupiter.api.Assertions.assertTrue(preview.length < original.length);
    }
    @Test void compactPublicProfilePreservesFieldsAndLegacyAvatar() throws Exception {
        var users = mock(UserService.class);
        var user = new User(); user.setId(2L); user.setUsername("Peer"); user.setBio("Bio");
        user.setEmail("private@example.invalid"); user.setAvatarUrl("data:image/png;base64,AQID");
        when(users.getUserById(2L)).thenReturn(user);
        var mvc = mvc(users, mock(CurrentUser.class));
        mvc.perform(get("/api/users/2/public-profile"))
            .andExpect(status().isOk()).andExpect(jsonPath("avatarUrl").value(user.getAvatarUrl()));
        mvc.perform(get("/api/users/2/public-profile").param("compact", "true"))
            .andExpect(status().isOk()).andExpect(jsonPath("avatarUrl").value(AvatarRepresentation.compact(2L, user.getAvatarUrl())))
            .andExpect(jsonPath("bio").value("Bio")).andExpect(jsonPath("email").doesNotExist());
    }
    @Test void compactSearchPreservesLegacyAvatarAndOmitsEmail() throws Exception {
        var users = mock(UserService.class);
        var current = mock(CurrentUser.class);
        var user = new User(); user.setId(2L); user.setPublicId("peer"); user.setUsername("Peer");
        user.setEmail("private@example.invalid"); user.setAvatarUrl("data:image/png;base64,AQID");
        when(users.searchUsersByPublicId("pe", 1L)).thenReturn(java.util.List.of(user));
        mvc(users, current).perform(get("/api/users/search").param("query", "pe").param("requesterId", "1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].avatarUrl").value(user.getAvatarUrl()));
        mvc(users, current).perform(get("/api/users/search").param("query", "pe").param("requesterId", "1").param("compact", "true"))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].avatarUrl").value(AvatarRepresentation.compact(2L, user.getAvatarUrl())))
            .andExpect(jsonPath("$[0].email").doesNotExist());
        verify(current, times(2)).require(1L);
    }
    @Test void attachmentCapacityReturnsRetryable503() throws Exception {
        ChatService chats = mock(ChatService.class);
        CurrentUser current = mock(CurrentUser.class);
        when(current.id()).thenReturn(2L);
        when(chats.getAttachmentContentType("fixture.enc")).thenReturn("application/octet-stream");
        when(chats.loadAttachmentAsResource("fixture.enc")).thenThrow(new com.penx.messenger.exception.AttachmentCapacityException());
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new com.penx.messenger.controller.ChatController(chats, current, mock(PushNotificationService.class)))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(get("/api/chats/files/fixture.enc"))
            .andExpect(status().isServiceUnavailable())
            .andExpect(header().string("Retry-After", "2"))
            .andExpect(header().string("Cache-Control", "no-store"));
        verify(chats).requireAttachmentAccess("fixture.enc", 2L);
    }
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
    @Test void compactAvatarIsVersionedAndLegacyValueIsUnchanged() {
        String original = "data:image/png;base64,AQID";
        String compact = AvatarRepresentation.compact(2L, original);
        org.junit.jupiter.api.Assertions.assertTrue(compact.matches("/api/users/2/avatar\\?v=[a-f0-9]{64}&preview=true"));
        org.junit.jupiter.api.Assertions.assertEquals(compact, AvatarRepresentation.compact(2L, original));
        org.junit.jupiter.api.Assertions.assertNotEquals(compact, AvatarRepresentation.compact(2L, original + "BA=="));
        org.junit.jupiter.api.Assertions.assertEquals("https://example.invalid/avatar.png", AvatarRepresentation.compact(2L, "https://example.invalid/avatar.png"));
    }
    @Test void avatarReturnsOriginalBytesWithPrivateCachePolicy() throws Exception {
        UserService users = mock(UserService.class);
        User user = new User(); user.setId(2L); user.setAvatarUrl("data:image/png;base64,AQID");
        when(users.getUserById(2L)).thenReturn(user);
        mvc(users, mock(CurrentUser.class)).perform(get("/api/users/2/avatar"))
            .andExpect(status().isOk()).andExpect(content().bytes(new byte[]{1, 2, 3}))
            .andExpect(content().contentType("image/png"))
            .andExpect(header().string("Cache-Control", "private, no-store"));
    }
    @Test void avatarRequiresIdentityBeforeReadingData() throws Exception {
        UserService users = mock(UserService.class);
        CurrentUser current = mock(CurrentUser.class);
        when(current.id()).thenThrow(new AccessDeniedException("denied"));
        mvc(users, current).perform(get("/api/users/2/avatar")).andExpect(status().isForbidden());
        mvc(users, current).perform(get("/api/users/2/avatar").param("preview", "true")).andExpect(status().isForbidden());
        verifyNoInteractions(users);
    }
    private MockMvc mvc(UserService users, CurrentUser current) {
        var privacy = mock(com.penx.messenger.service.PrivacyService.class);
        when(privacy.visibleOwners(anyLong(), anyCollection(), anyString())).thenAnswer(call ->
            java.util.Set.copyOf(call.<java.util.Collection<Long>>getArgument(1)));
        when(privacy.visibility(anyLong(), anyCollection(), anyList())).thenAnswer(call ->
            call.<java.util.List<String>>getArgument(2).stream().collect(java.util.stream.Collectors.toMap(
                field -> field, field -> field.equals("email") ? java.util.Set.<Long>of()
                    : java.util.Set.copyOf(call.<java.util.Collection<Long>>getArgument(1)))));
        return MockMvcBuilders.standaloneSetup(new UserController(users, mock(TokenService.class), current, privacy))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
    }

    @Test void deniedAttachmentNeverReadsFileBytes() throws Exception {
        ChatService chats = mock(ChatService.class);
        CurrentUser current = mock(CurrentUser.class);
        when(current.id()).thenReturn(2L);
        doThrow(new AccessDeniedException("denied")).when(chats).requireAttachmentAccess("fixture.bin", 2L);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new com.penx.messenger.controller.ChatController(chats, current, mock(PushNotificationService.class)))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(get("/api/chats/files/fixture.bin")).andExpect(status().isForbidden());
        verify(chats, never()).loadAttachmentAsResource(anyString());
        verify(chats, never()).getAttachmentContentType(anyString());
    }

    @Test void allowedAttachmentDisablesHttpCaching() throws Exception {
        ChatService chats = mock(ChatService.class);
        CurrentUser current = mock(CurrentUser.class);
        when(current.id()).thenReturn(2L);
        when(chats.getAttachmentContentType("fixture.bin")).thenReturn("application/octet-stream");
        when(chats.loadAttachmentAsResource("fixture.bin")).thenReturn(new org.springframework.core.io.ByteArrayResource(new byte[]{1, 2, 3}));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new com.penx.messenger.controller.ChatController(chats, current, mock(PushNotificationService.class))).build();
        mvc.perform(get("/api/chats/files/fixture.bin")).andExpect(status().isOk())
            .andExpect(content().bytes(new byte[]{1, 2, 3}))
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andExpect(header().string("X-Content-Type-Options", "nosniff"));
    }
}
