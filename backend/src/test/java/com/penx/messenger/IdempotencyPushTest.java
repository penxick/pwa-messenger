package com.penx.messenger;

import com.penx.messenger.controller.ChatController;
import com.penx.messenger.dto.*;
import com.penx.messenger.service.*;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;

class IdempotencyPushTest {
    @Test void repeatedAcknowledgementDoesNotSchedulePushAgain() {
        var chats = mock(ChatService.class);
        var current = mock(CurrentUser.class);
        var push = mock(PushNotificationService.class);
        var response = mock(MessageResponse.class);
        var sender = mock(UserResponse.class);
        when(response.getSender()).thenReturn(sender);
        when(sender.getUsername()).thenReturn("Fixture");
        var request = new SendMessageRequest(7L, 1L, "fixture");
        request.setClientRequestId(java.util.UUID.randomUUID().toString());
        when(chats.sendMessageOutcome(request)).thenReturn(new ChatService.SendOutcome(response, true),
            new ChatService.SendOutcome(response, false));
        var controller = new ChatController(chats, current, push);
        controller.sendMessage(request);
        controller.sendMessage(request);
        verify(push, times(1)).notifyChat(7L, 1L, "Fixture", "fixture");
    }
}
