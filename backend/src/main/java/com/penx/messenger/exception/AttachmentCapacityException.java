package com.penx.messenger.exception;

public class AttachmentCapacityException extends RuntimeException {
    public AttachmentCapacityException() {
        super("Сервис скачивания занят. Повторите попытку позже.");
    }
}
