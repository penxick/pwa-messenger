package com.penx.messenger;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penx.messenger.dto.OpenPrivateChatRequest;
import com.penx.messenger.entity.User;
import com.penx.messenger.repository.UserRepository;
import com.penx.messenger.service.ChatService;
import com.penx.messenger.service.TokenService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.lang.management.ManagementFactory;
import java.net.URI;
import java.net.http.*;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@ActiveProfiles("test")
@EnabledIfSystemProperty(named = "penx.media.load", matches = "true")
class MediaHttpLoadTest {
    private static final String ID = UUID.randomUUID().toString();
    @DynamicPropertySource static void isolated(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", () -> "jdbc:h2:mem:media-load-" + ID + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
        r.add("spring.datasource.driver-class-name", () -> "org.h2.Driver");
        r.add("spring.datasource.username", () -> "sa"); r.add("spring.datasource.password", () -> "");
        r.add("spring.jpa.hibernate.ddl-auto", () -> "create-drop");
        r.add("app.files.upload-directory", () -> "target/media-load-uploads/" + ID);
    }
    @Autowired UserRepository users;
    @Autowired ChatService chats;
    @Autowired TokenService tokens;
    @Autowired ObjectMapper json;
    @LocalServerPort int port;

    private User user(String prefix) {
        var u = new User(); String name = prefix + ID.replace("-", "").substring(0, 12);
        u.setUsername(name); u.setPublicId(name); u.setEmail(name + "@test.invalid"); u.setPassword("synthetic");
        return users.saveAndFlush(u);
    }
    private byte[] fixture(String format) throws Exception {
        var image = new BufferedImage(900, 600, BufferedImage.TYPE_INT_RGB);
        var random = new Random(42);
        try (var output = new ByteArrayOutputStream()) {
            for (int y = 0; y < 600; y++) for (int x = 0; x < 900; x++) image.setRGB(x, y, random.nextInt(0x1000000));
            assertTrue(ImageIO.write(image, format, output));
            byte[] bytes = output.toByteArray();
            assertTrue(bytes.length >= 128 * 1024 && bytes.length <= 8 * 1024 * 1024);
            return bytes;
        } finally { image.flush(); }
    }
    record Sample(int round, boolean preview, double milliseconds, int status, int bytes, long cpuNanos) {}
    private static long cpu() {
        return ((com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean()).getProcessCpuTime();
    }
    private static long gcCount() {
        return ManagementFactory.getGarbageCollectorMXBeans().stream().mapToLong(b -> Math.max(0, b.getCollectionCount())).sum();
    }
    private static long gcMillis() {
        return ManagementFactory.getGarbageCollectorMXBeans().stream().mapToLong(b -> Math.max(0, b.getCollectionTime())).sum();
    }
    private HttpRequest request(String path, String token, boolean preview) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path + (preview ? "?preview=true" : "")))
            .timeout(Duration.ofSeconds(20)).header("Authorization", "Bearer " + token).GET().build();
    }
    private Sample sample(HttpClient client, HttpRequest request, int round, boolean preview) throws Exception {
        long startCpu = cpu(), start = System.nanoTime();
        var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
        return new Sample(round, preview, (System.nanoTime() - start) / 1e6, response.statusCode(), response.body().length, cpu() - startCpu);
    }
    private Map<String, Object> summary(List<Sample> samples) {
        var durations = samples.stream().map(Sample::milliseconds).sorted().toList();
        return Map.of("samples", samples.size(), "p50Ms", durations.get((int) Math.ceil(durations.size() * .5) - 1),
            "p95Ms", durations.get((int) Math.ceil(durations.size() * .95) - 1),
            "totalCpuMs", samples.stream().mapToLong(Sample::cpuNanos).sum() / 1e6,
            "responseBytes", samples.stream().mapToLong(Sample::bytes).sum());
    }

    @Test void measureOriginalPreviewAndBoundedBursts() throws Exception {
        User a = user("loada"), b = user("loadb");
        long chat = chats.openPrivateChat(new OpenPrivateChatRequest(a.getId(), b.getPublicId())).getId();
        var report = new LinkedHashMap<String, Object>();
        var formats = new LinkedHashMap<String, Object>();
        var heap = ManagementFactory.getMemoryMXBean();
        var peak = new AtomicLong(heap.getHeapMemoryUsage().getUsed());
        var sampler = Executors.newSingleThreadScheduledExecutor(r -> { var t = new Thread(r, "media-heap-sample"); t.setDaemon(true); return t; });
        var workers = Executors.newFixedThreadPool(8);
        long initialHeap = heap.getHeapMemoryUsage().getUsed(), initialGc = gcCount(), initialGcMs = gcMillis();
        long totalCpu = cpu(), totalStart = System.nanoTime();
        sampler.scheduleAtFixedRate(() -> peak.accumulateAndGet(heap.getHeapMemoryUsage().getUsed(), Math::max), 0, 20, TimeUnit.MILLISECONDS);
        try (var client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(5)).build()) {
            String token = tokens.create(b);
            for (String format : List.of("png", "jpeg")) {
                byte[] original = fixture(format);
                var uploaded = chats.uploadAttachment(chat, a.getId(), new MockMultipartFile("file", "load." + format, "image/" + format, original)).getAttachments().getFirst();
                var fullRequest = request(uploaded.getUrl(), token, false);
                var previewRequest = request(uploaded.getUrl(), token, true);
                var full = client.send(fullRequest, HttpResponse.BodyHandlers.ofByteArray());
                assertEquals(200, full.statusCode());
                assertTrue(Arrays.equals(original, full.body()), "Original byte identity");
                var reduced = client.send(previewRequest, HttpResponse.BodyHandlers.ofByteArray());
                assertEquals(200, reduced.statusCode());
                assertTrue(reduced.body().length < original.length);
                var decoded = ImageIO.read(new ByteArrayInputStream(reduced.body()));
                assertEquals(320, decoded.getWidth()); decoded.flush();
                var samples = new ArrayList<Sample>();
                for (int round = -3; round < 30; round++) {
                    boolean firstPreview = round % 2 == 0;
                    for (boolean preview : new boolean[]{firstPreview, !firstPreview}) {
                        var value = sample(client, preview ? previewRequest : fullRequest, round, preview);
                        assertEquals(200, value.status());
                        assertEquals(preview ? reduced.body().length : original.length, value.bytes());
                        if (round >= 0) samples.add(value);
                    }
                }
                var bursts = new ArrayList<Map<String, Object>>();
                for (int wave = 0; wave < 4; wave++) {
                    var gate = new CountDownLatch(1);
                    var ready = new CountDownLatch(8);
                    var jobs = new ArrayList<Future<Sample>>();
                    final int round = wave;
                    for (int worker = 0; worker < 8; worker++) jobs.add(workers.submit(() -> { ready.countDown(); gate.await(); return sample(client, previewRequest, round, true); }));
                    assertTrue(ready.await(10, TimeUnit.SECONDS));
                    long waveCpu = cpu(), waveStart = System.nanoTime(); gate.countDown();
                    int smaller = 0, fallback = 0, capacity = 0;
                    var values = new ArrayList<Sample>();
                    for (var job : jobs) {
                        Sample value = job.get(25, TimeUnit.SECONDS); values.add(value);
                        if (value.status() == 503) capacity++;
                        else {
                            assertEquals(200, value.status());
                            if (value.bytes() == reduced.body().length) smaller++;
                            else { assertEquals(original.length, value.bytes()); fallback++; }
                        }
                    }
                    bursts.add(Map.of("wave", wave, "wallMs", (System.nanoTime() - waveStart) / 1e6,
                        "processCpuMs", (cpu() - waveCpu) / 1e6, "reduced", smaller, "originalFallback", fallback,
                        "capacity503", capacity, "requests", values));
                }
                var fullSamples = samples.stream().filter(s -> !s.preview()).toList();
                var previewSamples = samples.stream().filter(Sample::preview).toList();
                assertEquals(30, fullSamples.size()); assertEquals(30, previewSamples.size());
                var recovery = client.send(previewRequest, HttpResponse.BodyHandlers.ofByteArray());
                assertEquals(200, recovery.statusCode(), "Capacity recovers after bursts");
                assertEquals(reduced.body().length, recovery.body().length, "Preview slots recover, not just original fallback");
                formats.put(format, Map.of("originalBytes", original.length, "previewBytes", reduced.body().length,
                    "original", summary(fullSamples), "preview", summary(previewSamples), "pairs", samples, "bursts", bursts));
            }
            report.put("scope", "Loopback HTTP/JWT/encrypted files/H2; service-seeded uploads; 3 warmup pairs + 30 alternating measured pairs per format, 4x8 preview bursts; process CPU includes client/JVM/background work; sampled heap is not peak RSS or per-request allocation; not production throughput or browser paint");
            report.put("formats", formats);
            report.put("wallMs", (System.nanoTime() - totalStart) / 1e6);
            report.put("processCpuMs", (cpu() - totalCpu) / 1e6);
            report.put("heapInitialBytes", initialHeap); report.put("heapFinalBytes", heap.getHeapMemoryUsage().getUsed());
            report.put("heapSampledMaxBytes", peak.get()); report.put("heapMaxBytes", heap.getHeapMemoryUsage().getMax());
            report.put("gcCollections", gcCount() - initialGc); report.put("gcMillis", gcMillis() - initialGcMs);
            json.writerWithDefaultPrettyPrinter().writeValue(Path.of("target/media-http-load.json").toFile(), report);
            System.out.println("MEDIA HTTP LOAD OK: 120 measured paired responses + 64 burst responses; safe metrics target/media-http-load.json");
        } finally {
            workers.shutdownNow(); sampler.shutdownNow();
            try {
                assertTrue(workers.awaitTermination(30, TimeUnit.SECONDS));
                assertTrue(sampler.awaitTermination(5, TimeUnit.SECONDS));
            } finally { chats.deleteChat(chat, a.getId(), true); }
        }
    }
}
