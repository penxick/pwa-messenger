package com.penx.messenger.dto;

import java.util.List;

public record MessagePageResponse(List<MessageResponse> items, boolean hasMore,
        Long nextBefore, long clearedThroughMessageId, long recipientReadThrough, long historyRevision, MessageResponse.Quote pinnedMessage) {
    public MessagePageResponse(List<MessageResponse> items, boolean hasMore, Long nextBefore,
            long clearedThroughMessageId, long recipientReadThrough) {
        this(items, hasMore, nextBefore, clearedThroughMessageId, recipientReadThrough, 0, null);
    }
}
