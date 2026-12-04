package com.penx.messenger;

import com.penx.messenger.exception.BadRequestException;
import com.penx.messenger.service.CompatibleMediaTranscoder;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledOnOs;
import org.junit.jupiter.api.condition.OS;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.ByteArrayResource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;

class CompatibleMediaTranscoderTest {
    @Test void rejectsOversizeBeforeOpeningOriginal() {
        var touched = new AtomicBoolean();
        var converter = new CompatibleMediaTranscoder();
        assertThrows(BadRequestException.class, () -> converter.convert(() -> {
            touched.set(true); return new ByteArrayResource(new byte[1]);
        }, true, 101L * 1024 * 1024));
        assertFalse(touched.get());
    }
    @Test void rejectsPlaylistWithoutInvokingDemuxer() {
        byte[] input = "#EXTM3U\nfile:///etc/passwd\n".getBytes(StandardCharsets.UTF_8);
        var converter = new CompatibleMediaTranscoder();
        assertThrows(BadRequestException.class, () -> converter.convert(() -> new ByteArrayResource(input), true, input.length));
    }
    @Test @EnabledOnOs(OS.LINUX)
    void closingAResponseReleasesItsSlotAndDeletesPrivateFiles(@TempDir Path temp) throws Exception {
        Path sample = temp.resolve("input.mp4");
        Process generator;
        try {
            generator = new ProcessBuilder("ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=red:s=64x64:r=10:d=1", "-c:v", "libx264", "-threads", "1", "-y", sample.toString()).start();
        } catch (java.io.IOException unavailable) {
            org.junit.jupiter.api.Assumptions.abort("ffmpeg unavailable"); return;
        }
        assertEquals(0, generator.waitFor());
        byte[] bytes = Files.readAllBytes(sample);
        var converter = new CompatibleMediaTranscoder();
        String prefix = "penx-compatible-" + ProcessHandle.current().pid() + "-";
        long before;
        try (var paths = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) { before = paths.filter(p -> p.getFileName().toString().startsWith(prefix)).count(); }
        var first = converter.convert(() -> new ByteArrayResource(bytes), true, bytes.length);
        var second = converter.convert(() -> new ByteArrayResource(bytes), true, bytes.length);
        try {
            assertThrows(BadRequestException.class, () -> converter.convert(() -> new ByteArrayResource(bytes), true, bytes.length));
            first.getInputStream().close();
            var third = converter.convert(() -> new ByteArrayResource(bytes), true, bytes.length);
            third.getInputStream().close();
        } finally { second.getInputStream().close(); }
        try (var paths = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) { assertEquals(before, paths.filter(p -> p.getFileName().toString().startsWith(prefix)).count()); }
    }
}
