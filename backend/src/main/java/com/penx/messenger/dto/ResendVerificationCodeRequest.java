package com.penx.messenger.dto;

public class ResendVerificationCodeRequest {

    private Long userId;

    public ResendVerificationCodeRequest() {
    }

    public ResendVerificationCodeRequest(Long userId) {
        this.userId = userId;
    }

    public Long getUserId() {
        return userId;
    }

    public void setUserId(Long userId) {
        this.userId = userId;
    }
}