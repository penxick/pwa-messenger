package com.penx.messenger.exception;

/** Raised when stored attachment bytes fail the authenticated read/decryption check. */
public class AttachmentUnavailableException extends RuntimeException {
    public AttachmentUnavailableException(Throwable cause) {
        super("Вложение повреждено или недоступно", cause);
    }
}
