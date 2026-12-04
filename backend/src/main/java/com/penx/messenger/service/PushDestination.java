package com.penx.messenger.service;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.Locale;
import org.apache.http.impl.conn.SystemDefaultDnsResolver;

final class PushDestination {
    private PushDestination() {}

    static boolean accepts(String endpoint) {
        if (endpoint == null || endpoint.length() > 2048) return false;
        try {
            URI uri = URI.create(endpoint);
            String host = uri.getHost();
            if (host == null || !host.contains(".") || host.matches("[0-9.]+") || host.contains(":")) return false;
            String canonical = host.toLowerCase(Locale.ROOT).replaceFirst("\\.$", "");
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getRawUserInfo() == null
                && uri.getRawFragment() == null && (uri.getPort() == -1 || uri.getPort() == 443)
                && !canonical.equals("localhost") && !canonical.endsWith(".localhost")
                && !canonical.endsWith(".local");
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    static InetAddress[] resolve(String host) throws UnknownHostException {
        // The connection manager uses these exact addresses for the socket connection.
        return requirePublicAddresses(SystemDefaultDnsResolver.INSTANCE.resolve(host));
    }

    static InetAddress[] requirePublicAddresses(InetAddress[] addresses) throws UnknownHostException {
        if (addresses.length == 0 || Arrays.stream(addresses).anyMatch(address -> !isPublic(address))) {
            throw new UnknownHostException("Push destination is outside the public address policy");
        }
        return addresses;
    }

    private static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] ip = address.getAddress();
        int a = ip[0] & 255, b = ip[1] & 255, c = ip[2] & 255;
        if (ip.length == 4) {
            // Special-purpose ranges beyond Java's built-in local address checks.
            return a > 0 && a < 224 && !(a == 100 && b >= 64 && b <= 127)
                && !(a == 192 && (b == 0 && (c == 0 || c == 2) || b == 88 && c == 99))
                && !(a == 198 && (b == 18 || b == 19 || b == 51 && c == 100))
                && !(a == 203 && b == 0 && c == 113);
        }
        // Global unicast only. Exclude transition, protocol-assignment and documentation ranges.
        return (a & 0xe0) == 0x20 && !(a == 0x20 && (b == 0x02
            || b == 0x01 && (c < 2 || c == 0x0d && (ip[3] & 255) == 0xb8)))
            && !(a == 0x3f && b == 0xff && c < 16);
    }
}
