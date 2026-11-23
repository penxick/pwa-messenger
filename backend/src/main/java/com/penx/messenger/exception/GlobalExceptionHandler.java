
package com.penx.messenger.exception;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;

@RestControllerAdvice
public class GlobalExceptionHandler {
    @ExceptionHandler(com.penx.messenger.service.MessageRateLimiter.RateLimitException.class)
    public ResponseEntity<Map<String, Object>> handleRateLimit(com.penx.messenger.service.MessageRateLimiter.RateLimitException ex) {
        return ResponseEntity.status(429).header("Retry-After", Long.toString(ex.retryAfter()))
                .body(Map.of("message", "Слишком много сообщений. Попробуйте немного позже."));
    }

    private static final Logger log =
            LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(org.springframework.security.access.AccessDeniedException.class)
    public ResponseEntity<Map<String, Object>> handleForbidden(Exception ex) {
        return buildResponse(HttpStatus.FORBIDDEN, "Нет доступа");
    }

    @ExceptionHandler(UserNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleUserNotFound(
            UserNotFoundException ex) {
        return buildResponse(HttpStatus.NOT_FOUND, ex.getMessage());
    }

    @ExceptionHandler(PublicIdAlreadyExistsException.class)
    public ResponseEntity<Map<String, Object>> handlePublicIdAlreadyExists(
            PublicIdAlreadyExistsException ex) {
        return buildResponse(HttpStatus.CONFLICT, ex.getMessage());
    }

    @ExceptionHandler(MessageConflictException.class)
    public ResponseEntity<Map<String, Object>> handleMessageConflict(MessageConflictException ex) {
        return buildResponse(HttpStatus.CONFLICT, ex.getMessage());
    }

    @ExceptionHandler(BadRequestException.class)
    public ResponseEntity<Map<String, Object>> handleBadRequest(
            BadRequestException ex) {
        return buildResponse(HttpStatus.BAD_REQUEST, ex.getMessage());
    }

    @ExceptionHandler(PushCapacityException.class)
    public ResponseEntity<Map<String, Object>> handlePushCapacity(PushCapacityException ex) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header("Retry-After", "2").header("Cache-Control", "no-store")
                .body(buildResponse(HttpStatus.SERVICE_UNAVAILABLE, ex.getMessage()).getBody());
    }

    @ExceptionHandler(AttachmentCapacityException.class)
    public ResponseEntity<Map<String, Object>> handleAttachmentCapacity(AttachmentCapacityException ex) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header("Retry-After", "2").header("Cache-Control", "no-store")
                .body(buildResponse(HttpStatus.SERVICE_UNAVAILABLE, ex.getMessage()).getBody());
    }

    @ExceptionHandler(AttachmentUnavailableException.class)
    public ResponseEntity<Map<String, Object>> handleAttachmentUnavailable(AttachmentUnavailableException ex) {
        return buildResponse(HttpStatus.UNPROCESSABLE_ENTITY, "Вложение повреждено или недоступно");
    }

    @ExceptionHandler({org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
            org.springframework.web.multipart.support.MissingServletRequestPartException.class,
            org.springframework.web.bind.MissingServletRequestParameterException.class})
    public ResponseEntity<Map<String, Object>> handleInvalidParameter(Exception ex) {
        return buildResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса");
    }

    @ExceptionHandler(org.springframework.http.converter.HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, Object>> handleMalformedBody(
            org.springframework.http.converter.HttpMessageNotReadableException ex) {
        return buildResponse(HttpStatus.BAD_REQUEST, "Некорректное тело запроса");
    }

    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    public ResponseEntity<Map<String, Object>> handleUploadTooLarge() {
        return buildResponse(HttpStatus.PAYLOAD_TOO_LARGE, "Вложение превышает допустимый размер");
    }

    @ExceptionHandler({org.springframework.web.HttpRequestMethodNotSupportedException.class,
            org.springframework.web.HttpMediaTypeNotSupportedException.class,
            org.springframework.web.servlet.resource.NoResourceFoundException.class})
    public ResponseEntity<Map<String, Object>> handleRequestProtocolError(Exception ex) {
        var error = (org.springframework.web.ErrorResponse) ex;
        var status = HttpStatus.valueOf(error.getStatusCode().value());
        String message = switch (status) {
            case METHOD_NOT_ALLOWED -> "Метод запроса не поддерживается";
            case UNSUPPORTED_MEDIA_TYPE -> "Тип содержимого запроса не поддерживается";
            default -> "Ресурс не найден";
        };
        return ResponseEntity.status(status).headers(error.getHeaders())
                .body(buildResponse(status, message).getBody());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleOther(
            Exception ex) {

        log.error("Необработанная ошибка на сервере", ex);

        return buildResponse(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "Внутренняя ошибка сервера"
        );
    }

    private ResponseEntity<Map<String, Object>> buildResponse(
            HttpStatus status, String message) {

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("timestamp", LocalDateTime.now());
        body.put("status", status.value());
        body.put("error", status.getReasonPhrase());
        body.put("message", message);

        return new ResponseEntity<>(body, status);
    }
}
