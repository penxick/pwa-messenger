package com.penx.messenger.service;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PushDestinationTest {
    @Test void permitsOrdinaryPublicDnsAnswersAndRejectsAnyNonPublicAnswer() throws Exception {
        var publicAnswers = new InetAddress[] {
            InetAddress.getByName("8.8.8.8"), InetAddress.getByName("2606:4700::1")
        };
        assertSame(publicAnswers, PushDestination.requirePublicAddresses(publicAnswers));
        for (String literal : List.of("0.0.0.0", "127.0.0.1", "10.0.0.1", "100.64.0.1",
                "169.254.0.1", "192.0.2.1", "192.168.0.1", "198.18.0.1", "224.0.0.1",
                "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "2002::1")) {
            var mixedAnswers = new InetAddress[] {publicAnswers[0], InetAddress.getByName(literal)};
            assertThrows(UnknownHostException.class, () -> PushDestination.requirePublicAddresses(mixedAnswers), literal);
        }
        assertThrows(UnknownHostException.class, () -> PushDestination.requirePublicAddresses(new InetAddress[0]));
    }
}
