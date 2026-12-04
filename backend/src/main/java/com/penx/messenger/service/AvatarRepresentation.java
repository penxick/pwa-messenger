package com.penx.messenger.service;

public final class AvatarRepresentation {
    private AvatarRepresentation() {}
    public static String compact(long userId, String value) {
        if (value == null || !value.startsWith("data:image/") || !value.contains(";base64,")) return value;
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                .digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return "/api/users/" + userId + "/avatar?v=" + java.util.HexFormat.of().formatHex(digest) + "&preview=true";
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
