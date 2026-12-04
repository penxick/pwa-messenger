package com.penx.messenger;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LoadDatabaseSafetyTest {
    final String nonce="a".repeat(32),password="b".repeat(32),name="penx-test-"+nonce,url="jdbc:postgresql://127.0.0.1:55432/penx_fixture";
    @Test void ownedFixtureRequiresMatchingRuntimeFacts() {
        var target=LoadDatabaseSafety.target(url,name,nonce,"penx_fixture",password);
        assertDoesNotThrow(()->LoadDatabaseSafety.verifyFacts(target,nonce+"|true|true|127.0.0.1|55432\r\n"));
    }
    @Test void remoteDockerContextsAndOverridesAreRejected() {
        assertDoesNotThrow(()->LoadDatabaseSafety.verifyLocalEndpoint("npipe:////./pipe/dockerDesktopLinuxEngine\n",null));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyLocalEndpoint("tcp://remote:2376",null));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyLocalEndpoint("npipe:////./pipe/dockerDesktopLinuxEngine","tcp://remote:2376"));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyLocalEndpoint("npipe:////remote/pipe/docker",null));
    }
    @Test void jsonInspectionPreservesStrictOwnershipWithoutQuotedGoKeys() {
        var target=LoadDatabaseSafety.target(url,name,nonce,"penx_fixture",password);
        String facts="{\"penx.test-invocation\":\""+nonce+"\",\"penx.disposable-test\":\"true\"}\ntrue\n{\"5432/tcp\":[{\"HostIp\":\"127.0.0.1\",\"HostPort\":\"55432\"}]}\n";
        assertDoesNotThrow(()->LoadDatabaseSafety.verifyInspectionJson(target,facts));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyInspectionJson(target,facts.replace("55432","5432")));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyInspectionJson(target,facts.replace(nonce,"c".repeat(32))));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyInspectionJson(target,"invalid\ntrue\n{}"));
    }
    @Test void untrustedConnectionParametersAreRejectedBeforeInspection() {
        for(String value:new String[]{"jdbc:postgresql://localhost:55432/penx_fixture","jdbc:postgresql://127.0.0.1:55432/messenger","jdbc:postgresql://127.0.0.1:55432/penx_fixture?options=x","jdbc:postgresql://127.0.0.1:99999/penx_fixture","jdbc:postgresql://remote:5432/penx_fixture"})
            assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.target(value,name,nonce,"penx_fixture",password));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.target(url,"pwa-messenger-database-1",nonce,"penx_fixture",password));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.target(url,name,nonce,"postgres",password));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.target(url,name,nonce,"penx_fixture",""));
        assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.target(null,name,nonce,"penx_fixture",password));
    }
    @Test void foreignStoppedOrMismatchedContainersCannotAuthorizeDdl() {
        var target=LoadDatabaseSafety.target(url,name,nonce,"penx_fixture",password);
        for(String facts:new String[]{"c".repeat(32)+"|true|true|127.0.0.1|55432",nonce+"|false|true|127.0.0.1|55432",nonce+"|true|false|127.0.0.1|55432",nonce+"|true|true|0.0.0.0|55432",nonce+"|true|true|127.0.0.1|5432"})
            assertThrows(IllegalStateException.class,()->LoadDatabaseSafety.verifyFacts(target,facts));
    }
}
