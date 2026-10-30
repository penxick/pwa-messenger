package com.penx.messenger;

import com.penx.messenger.controller.ChatController;
import com.penx.messenger.service.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.core.io.InputStreamResource;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Base64;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AttachmentHttpTest {
    @TempDir Path directory;
    @TestConfiguration @EnableWebMvc static class WebConfig {}

    @Test void tcpResetClosesDecryptedStreamAndAllowsNextDownload() throws Exception {
        var encryption = new FileEncryptionService(Base64.getEncoder().encodeToString(new byte[32]), 1, 32L * 1024 * 1024);
        Path file = directory.resolve("fixture.enc");
        encryption.encrypt(new ByteArrayInputStream(new byte[16 * 1024 * 1024]), file);
        var closed = new CountDownLatch(1);
        var bytesRead = new java.util.concurrent.atomic.AtomicLong();
        ChatService chats = mock(ChatService.class);
        CurrentUser current = mock(CurrentUser.class);
        when(current.id()).thenReturn(2L);
        when(chats.getAttachmentContentType("fixture.enc")).thenReturn("application/octet-stream");
        when(chats.loadAttachmentAsResource("fixture.enc")).thenAnswer(invocation ->
            new InputStreamResource(new FilterInputStream(encryption.openDecrypted(file)) {
                @Override public int read(byte[] bytes, int offset, int length) throws IOException {
                    int count = super.read(bytes, offset, length);
                    if (count > 0) bytesRead.addAndGet(count);
                    return count;
                }
                @Override public void close() throws IOException {
                    try { super.close(); } finally { closed.countDown(); }
                }
            }));
        var context = new AnnotationConfigWebApplicationContext();
        context.register(WebConfig.class);
        context.addBeanFactoryPostProcessor(factory -> factory.registerSingleton("chatController",
            new ChatController(chats, current, mock(PushNotificationService.class))));
        var factory = new TomcatServletWebServerFactory(0);
        factory.setAddress(InetAddress.getLoopbackAddress());
        factory.setBaseDirectory(directory.resolve("tomcat").toFile());
        var server = factory.getWebServer(servletContext -> {
            var servlet = servletContext.addServlet("dispatcher", new DispatcherServlet(context));
            servlet.setLoadOnStartup(1);
            servlet.addMapping("/");
        });
        try {
            server.start();
            try (Socket socket = new Socket()) {
                socket.setReceiveBufferSize(1024);
                socket.connect(new InetSocketAddress(InetAddress.getLoopbackAddress(), server.getPort()));
                socket.setSoTimeout(15000);
                socket.getOutputStream().write("GET /api/chats/files/fixture.enc HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                var input = socket.getInputStream();
                var header = new ByteArrayOutputStream();
                while (!header.toString(StandardCharsets.US_ASCII).endsWith("\r\n\r\n")) {
                    int value = input.read();
                    assertNotEquals(-1, value);
                    header.write(value);
                    assertTrue(header.size() < 16384);
                }
                assertTrue(header.toString(StandardCharsets.US_ASCII).startsWith("HTTP/1.1 200"));
                assertNotEquals(-1, input.read());
                socket.setSoLinger(true, 0); // Real TCP reset while the response is still being sent.
            }
            assertTrue(closed.await(15, TimeUnit.SECONDS), "HTTP converter must close the resource on disconnect");
            assertTrue(bytesRead.get() < 16L * 1024 * 1024, "The client must disconnect before the complete response is sent");
            try (var next = encryption.openDecrypted(file)) {
                assertEquals(16L * 1024 * 1024, next.transferTo(OutputStream.nullOutputStream()));
            }
            verify(chats).requireAttachmentAccess("fixture.enc", 2L);
        } finally {
            server.stop();
            context.close();
            server.destroy();
        }
    }
}
