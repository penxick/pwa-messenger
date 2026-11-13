package com.penx.messenger.controller;

// Контроллер пользователя: принимает HTTP-запросы, связанные с регистрацией, поиском и обновлением данных пользователя.

import com.penx.messenger.dto.LoginRequest;
import com.penx.messenger.dto.RegisterUserRequest;
import com.penx.messenger.dto.UpdatePasswordRequest;
import com.penx.messenger.dto.UpdatePublicIdRequest;
import com.penx.messenger.dto.UserResponse;
import com.penx.messenger.entity.User;
import com.penx.messenger.service.UserService;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.ResponseEntity;
import java.util.Map;
import java.util.List;
import com.penx.messenger.dto.UpdateProfileRequest;
import com.penx.messenger.dto.UserProfileResponse;

@RestController
@RequestMapping("/api/users")
public class UserController {

    private final UserService userService;
    private final com.penx.messenger.service.TokenService tokenService;
    private final com.penx.messenger.service.CurrentUser currentUser;

    public UserController(UserService userService,
                          com.penx.messenger.service.TokenService tokenService,
                          com.penx.messenger.service.CurrentUser currentUser) {
        this.userService = userService;
        this.tokenService = tokenService;
        this.currentUser = currentUser;
    }

    // Регистрирует нового пользователя.
    @PostMapping("/register")
    public UserResponse registerUser(@RequestBody RegisterUserRequest request) {
        User user = userService.registerUser(request);
        return toResponse(user);
    }

    // Выполняет вход пользователя по publicId и паролю.
    @PostMapping("/login")
    public ResponseEntity<?> loginUser(@RequestBody LoginRequest request) {
        // Пароль уже проверен в UserService. До проверки пароля
        // информацию о подтверждении почты не раскрываем.
        User user = userService.loginUser(request.getPublicId(), request.getPassword());

        if (!user.isEmailVerified()) {
            return ResponseEntity.status(403).body(Map.of(
                "message", "Сначала подтвердите почту",
                "code", "EMAIL_NOT_VERIFIED",
                "userId", user.getId(),
                "email", user.getEmail()
            ));
        }

        return ResponseEntity.ok(Map.of("user", toResponse(user), "token", tokenService.create(user)));
    }

    // Возвращает пользователя по publicId.
    @GetMapping("/public/{publicId}")
    public UserResponse getUserByPublicId(@PathVariable String publicId) {
        User user = userService.getUserByPublicId(publicId);
        return new UserResponse(user.getId(), user.getPublicId(), user.getUsername(),
                null, user.getCreatedAt(), user.getAvatarUrl());
    }

    // Подсказки новых пользователей по префиксу publicId, без email и других приватных полей.
    @GetMapping("/search")
    public List<Map<String, Object>> searchUsers(@RequestParam String query,
                                                  @RequestParam long requesterId,
                                                  @RequestParam(defaultValue = "false") boolean compact) {
        currentUser.require(requesterId);
        return userService.searchUsersByPublicId(query, requesterId).stream()
                .map(user -> {
                    Map<String, Object> item = new java.util.LinkedHashMap<>();
                    item.put("id", user.getId());
                    item.put("publicId", user.getPublicId());
                    item.put("username", user.getUsername());
                    item.put("avatarUrl", compact ? com.penx.messenger.service.AvatarRepresentation.compact(user.getId(), user.getAvatarUrl()) : user.getAvatarUrl());
                    return item;
                })
                .toList();
    }

    // Обновляет publicId пользователя по внутреннему id.
    @PatchMapping("/{id}/public-id")
    public UserResponse updatePublicId(@PathVariable long id, @RequestBody UpdatePublicIdRequest request) {
        currentUser.require(id);
        User user = userService.updatePublicId(id, request.getPublicId());
        return toResponse(user);
    }

    // Обновляет пароль пользователя по внутреннему id.
    @PatchMapping("/{id}/password")
    public UserResponse updatePassword(@PathVariable long id, @RequestBody UpdatePasswordRequest request) {
        currentUser.require(id);
        User user = userService.updatePassword(id, request.getOldPassword(), request.getNewPassword());
        return toResponse(user);
    }

    // Преобразует сущность User в безопасный ответ без пароля.
    private UserResponse toResponse(User user) {
        return new UserResponse(
            user.getId(),
            user.getPublicId(),
            user.getUsername(),
            user.getEmail(),
            user.getCreatedAt(),
            user.getAvatarUrl()
    );
    }

        // Возвращает профиль текущего пользователя по id.
    @GetMapping("/{id}/profile")
    public UserProfileResponse getProfile(@PathVariable Long id) {
        currentUser.require(id);
        User user = userService.getUserById(id);
        return toProfileResponse(user, true);
    }

    @GetMapping("/{id}/avatar")
    public ResponseEntity<byte[]> getAvatar(@PathVariable Long id,
            @RequestParam(defaultValue = "false") boolean preview) {
        currentUser.id();
        String value = userService.getUserById(id).getAvatarUrl();
        if (value == null || !value.startsWith("data:image/") || !value.contains(";base64,"))
            return ResponseEntity.notFound().build();
        int separator = value.indexOf(";base64,");
        try {
            byte[] bytes = java.util.Base64.getDecoder().decode(value.substring(separator + 8));
            String contentType = value.substring(5, separator);
            var image = preview ? com.penx.messenger.service.AvatarPreview.create(bytes, contentType)
                : new com.penx.messenger.service.AvatarPreview.Result(bytes, contentType);
            return ResponseEntity.ok().header("Cache-Control", "private, no-store")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(org.springframework.http.MediaType.parseMediaType(image.contentType()))
                .body(image.bytes());
        } catch (IllegalArgumentException invalid) { return ResponseEntity.notFound().build(); }
    }

    // Возвращает публичный профиль пользователя по id.
    @GetMapping("/{id}/public-profile")
    public UserProfileResponse getPublicProfile(@PathVariable Long id,
            @RequestParam(defaultValue = "false") boolean compact) {
        User user = userService.getUserById(id);
        UserProfileResponse response = toProfileResponse(user, false);
        if (compact) response.setAvatarUrl(com.penx.messenger.service.AvatarRepresentation.compact(user.getId(), user.getAvatarUrl()));
        return response;
    }

    // Обновляет профиль пользователя.
    @PatchMapping("/{id}/profile")
    public UserProfileResponse updateProfile(@PathVariable Long id, @RequestBody UpdateProfileRequest request) {
        currentUser.require(id);
        User user = userService.updateProfile(
                id,
                request.getUsername(),
                request.getPublicId(),
                request.getBio(),
                request.getBirthDate(),
                request.getAvatarUrl()
        );

        return toProfileResponse(user, true);
    }

    private UserProfileResponse toProfileResponse(User user, boolean includeEmail) {
    UserProfileResponse response = new UserProfileResponse();
    response.setId(user.getId());
    response.setPublicId(user.getPublicId());
    response.setUsername(user.getUsername());
    response.setBio(user.getBio());
    response.setBirthDate(user.getBirthDate());
    response.setAvatarUrl(user.getAvatarUrl());
    response.setCreatedAt(user.getCreatedAt());
    response.setEmailVerified(user.isEmailVerified());

    if (includeEmail) {
        response.setEmail(user.getEmail());
    }

    return response;
}
}
