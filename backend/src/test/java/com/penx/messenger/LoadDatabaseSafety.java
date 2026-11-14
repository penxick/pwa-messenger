package com.penx.messenger;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

final class LoadDatabaseSafety {
    record Target(String url,String name,String nonce,int port) {}
    static Target target(String url,String name,String nonce,String username,String password) {
        if(url==null||name==null||nonce==null||!nonce.matches("[a-f0-9]{32}")||!name.equals("penx-test-"+nonce)
            ||!"penx_fixture".equals(username)||password==null||!password.matches("[a-f0-9]{32}"))
            throw new IllegalStateException("Owned disposable PostgreSQL parameters required");
        var match=Pattern.compile("jdbc:postgresql://127\\.0\\.0\\.1:([1-9][0-9]{0,4})/penx_fixture").matcher(url);
        if(!match.matches())throw new IllegalStateException("Disposable loopback fixture URL required");
        int port=Integer.parseInt(match.group(1));if(port>65535)throw new IllegalStateException("Invalid fixture port");
        return new Target(url,name,nonce,port);
    }
    static void verifyFacts(Target target,String facts) {
        if(!((target.nonce()+"|true|true|127.0.0.1|"+target.port()).equals(facts.trim())))
            throw new IllegalStateException("Disposable container ownership/state/port mismatch");
    }
    static void verifyLocalEndpoint(String endpoint,String override) {
        if(endpoint==null||!endpoint.trim().startsWith("npipe:////./pipe/")||(override!=null&&!override.isBlank()&&!override.startsWith("npipe:////./pipe/")))
            throw new IllegalStateException("Local Windows Docker endpoint required");
    }
    static void verifyInspectionJson(Target target,String output) {
        try {
            var lines=output.strip().split("\\R");if(lines.length!=3)throw new IllegalStateException("Incomplete container facts");
            var mapper=new com.fasterxml.jackson.databind.ObjectMapper();
            var labels=mapper.readTree(lines[0]);var port=mapper.readTree(lines[2]).path("5432/tcp").path(0);
            verifyFacts(target,labels.path("penx.test-invocation").asText()+"|"+labels.path("penx.disposable-test").asText()+"|"+lines[1]+"|"+port.path("HostIp").asText()+"|"+port.path("HostPort").asText());
        } catch(java.io.IOException error){throw new IllegalStateException("Cannot parse disposable container facts");}
    }
    static Target verifiedPostgres() {
        var target=target(System.getProperty("spring.datasource.url"),System.getProperty("penx.load.container"),System.getProperty("penx.load.invocation"),System.getProperty("spring.datasource.username"),System.getProperty("spring.datasource.password"));
        Process inspect=null;
        try {
            String override=System.getenv("DOCKER_HOST");
            if(override!=null&&!override.isBlank())verifyLocalEndpoint(override,override);
            inspect=new ProcessBuilder("docker","context","inspect","--format","{{.Endpoints.docker.Host}}").redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if(!inspect.waitFor(5,TimeUnit.SECONDS)||inspect.exitValue()!=0)throw new IllegalStateException("Cannot verify local Docker context");
            verifyLocalEndpoint(new String(inspect.getInputStream().readAllBytes(),StandardCharsets.UTF_8),override);
            // No quoted Go keys in argv: Windows Java transport strips nested quotes.
            String format="{{json .Config.Labels}}{{println}}{{.State.Running}}{{println}}{{json .NetworkSettings.Ports}}";
            inspect=new ProcessBuilder("docker","inspect","--format",format,target.name()).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if(!inspect.waitFor(5,TimeUnit.SECONDS)||inspect.exitValue()!=0)throw new IllegalStateException("Cannot verify disposable container");
            verifyInspectionJson(target,new String(inspect.getInputStream().readAllBytes(),StandardCharsets.UTF_8));return target;
        } catch(java.io.IOException error){throw new IllegalStateException("Disposable container verification unavailable",error);}
        catch(InterruptedException error){Thread.currentThread().interrupt();throw new IllegalStateException("Disposable verification interrupted",error);}
        finally {if(inspect!=null&&inspect.isAlive())inspect.destroyForcibly();}
    }
}
