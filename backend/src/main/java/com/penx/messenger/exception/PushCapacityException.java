package com.penx.messenger.exception;

public class PushCapacityException extends RuntimeException {
    public PushCapacityException() {
        super("Очередь push-уведомлений занята");
    }
}
