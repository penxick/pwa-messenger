package com.penx.messenger.exception;

public class MessageConflictException extends RuntimeException {
    public MessageConflictException(String message) {
        super(message);
    }
}
