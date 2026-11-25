package com.penx.messenger.service;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
public class CurrentUser {
    public Long optionalId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.isAuthenticated() && auth.getPrincipal() instanceof org.springframework.security.oauth2.jwt.Jwt jwt ? Long.parseLong(jwt.getSubject()) : null;
    }
    public long id() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof org.springframework.security.oauth2.jwt.Jwt jwt)) {
            throw new AccessDeniedException("Требуется авторизация");
        }
        return Long.parseLong(jwt.getSubject());
    }
    public void require(long requestedId) {
        if (id() != requestedId) throw new AccessDeniedException("Нет доступа к чужому аккаунту");
    }
}
