package com.penx.messenger.dto;

import java.util.List;

public record MessagePageResponse(List<MessageResponse> items, boolean hasMore,
        Long nextBefore, long clearedThroughMessageId, long recipientReadThrough) {}
