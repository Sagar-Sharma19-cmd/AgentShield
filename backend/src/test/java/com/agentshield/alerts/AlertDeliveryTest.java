package com.agentshield.alerts;

import com.agentshield.alerts.FakeSmtpServer.Certificate;
import com.agentshield.alerts.FakeSmtpServer.Mode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.function.BooleanSupplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Grouping, flood limits, retries, and one channel failing while another delivers. */
class AlertDeliveryTest {

    private static final Duration LONG = Duration.ofHours(1);
    private static final UUID REVIEW_ID = UUID.fromString("11111111-2222-4333-8444-555555555555");

    private final List<AlertService> services = new ArrayList<>();

    /** A channel in memory. {@code behaviour} can block or throw. */
    private static final class MemoryChannel implements AlertChannel {
        interface Behaviour {
            void run() throws AlertDeliveryException;
        }

        final List<AlertMessage> sent = new CopyOnWriteArrayList<>();
        final List<AlertMessage> attempts = new CopyOnWriteArrayList<>();
        final String id;
        final DeliveryRules rules;
        volatile Behaviour behaviour = () -> { };
        boolean enabled = true;

        MemoryChannel(String id, DeliveryRules rules) {
            this.id = id;
            this.rules = rules;
        }

        @Override public String id() { return id; }
        @Override public String name() { return id; }
        @Override public boolean enabled() { return enabled; }
        @Override public String problem() { return null; }
        @Override public String maskedRecipient() { return "•••"; }
        @Override public DeliveryRules rules() { return rules; }

        @Override
        public void send(AlertMessage message) throws AlertDeliveryException {
            attempts.add(message);
            behaviour.run();
            sent.add(message);
        }
    }

    private AlertService service(AlertChannel... channels) {
        AlertService service = new AlertService(List.of(channels), Clock.systemUTC(), "http://localhost:3000/");
        service.start();
        services.add(service);
        return service;
    }

    @AfterEach
    void stop() {
        services.forEach(AlertService::stop);
    }

    private static AlertEvent event(AlertType type, String resource) {
        return new AlertEvent(type, "bot", "shell", "EXECUTE", resource, "Because.", 75,
                Instant.parse("2027-01-01T10:00:00Z"),
                type.needsPerson() ? REVIEW_ID : null,
                type.needsPerson() ? Instant.parse("2027-01-01T10:30:00Z") : null);
    }

    private static void await(BooleanSupplier condition) throws InterruptedException {
        long end = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (!condition.getAsBoolean()) {
            assertTrue(System.nanoTime() < end, "timed out");
            Thread.sleep(10);
        }
    }

    @Test
    @DisplayName("Email rules: a held review goes out at once, denials and redactions arrive as one message")
    void grouping() throws Exception {
        MemoryChannel email = new MemoryChannel("email", new DeliveryRules(true, Duration.ofSeconds(1), 12, LONG));
        AlertService service = service(email);
        service.onAlert(event(AlertType.DENIED, "/first"));
        service.onAlert(event(AlertType.DENIED, "/second"));
        service.onAlert(event(AlertType.INJECTION_REDACTED, "output:shell"));
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));

        await(() -> email.sent.size() == 2);
        AlertMessage review = email.sent.get(0);
        assertEquals("[AgentShield] REVIEW needed: bot", review.subject());
        assertFalse(review.subject().contains("/held"));
        assertTrue(review.body().contains("Resource: /held\n"), review.body());
        assertTrue(review.body().contains("Review: " + REVIEW_ID + "\nExpires: 2027-01-01 10:30:00 UTC\n"), review.body());
        // localhost is not a public address, so there is no link.
        assertTrue(review.body().endsWith("\nOpen Reviews in the AgentShield console"), review.body());
        AlertMessage grouped = email.sent.get(1);
        assertEquals("[AgentShield] 2 denied, 1 redacted: bot", grouped.subject());
        assertTrue(grouped.body().contains("/first") && grouped.body().contains("/second"), grouped.body());
    }

    @Test
    @DisplayName("A flood of denials is limited and counted, and cannot crowd out a held review")
    void flood() throws Exception {
        MemoryChannel chat = new MemoryChannel("chat", new DeliveryRules(false, Duration.ofSeconds(1), 4, LONG));
        AlertService service = service(chat);
        for (int i = 0; i < 100; i++) {
            service.onAlert(event(AlertType.DENIED, "/d" + i));
        }
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));

        await(() -> chat.sent.size() == 4);
        assertEquals(List.of("[AgentShield] DENY: bot", "[AgentShield] DENY: bot", "[AgentShield] REVIEW needed: bot",
                "[AgentShield] 98 denied: bot"), chat.sent.stream().map(AlertMessage::subject).toList());
        assertTrue(chat.sent.get(3).body().contains("and 78 more"), chat.sent.get(3).body());
    }

    @Test
    @DisplayName("Held reviews over the limit join the next group instead of being lost")
    void reviewsOverTheLimit() throws Exception {
        MemoryChannel email = new MemoryChannel("email", new DeliveryRules(true, Duration.ofMillis(500), 1, LONG));
        AlertService service = service(email);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/one"));
        service.onAlert(event(AlertType.DENIED, "/denied"));
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/two"));
        await(() -> email.sent.size() == 2);
        assertEquals("[AgentShield] 1 held for review, 1 denied: bot", email.sent.get(1).subject());
        assertTrue(email.sent.get(1).body().contains("  review " + REVIEW_ID + ", expires 10:30:00\n"),
                email.sent.get(1).body());
        assertTrue(email.sent.get(1).body().indexOf("/two") < email.sent.get(1).body().indexOf("/denied"));
    }

    @Test
    @DisplayName("A blocked channel never blocks the caller or the other channel, and a full queue is counted")
    void slowChannel() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        DeliveryRules rules = new DeliveryRules(false, Duration.ofMillis(300), 10, LONG);
        MemoryChannel slow = new MemoryChannel("slow", rules);
        slow.behaviour = () -> {
            try {
                release.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        MemoryChannel fast = new MemoryChannel("fast", rules);
        AlertService service = service(slow, fast);
        long start = System.nanoTime();
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));
        await(() -> fast.sent.size() == 1 && slow.attempts.size() == 1);
        int total = ChannelWorker.QUEUE_CAPACITY + 200;
        for (int i = 0; i < total; i++) {
            service.onAlert(event(AlertType.DENIED, "/d"));
        }
        assertTrue(System.nanoTime() - start < Duration.ofSeconds(5).toNanos());
        assertTrue(slow.sent.isEmpty());
        release.countDown();
        // 1 review, 4 more denials within half the limit, then groups. Every denial is delivered or counted.
        await(() -> slow.sent.stream().mapToInt(AlertDeliveryTest::denials).sum() == total);
    }

    private static int denials(AlertMessage message) {
        String subject = message.subject().replace("[AgentShield] ", "");
        return subject.startsWith("DENY") ? 1 : subject.contains(" denied") ? Integer.parseInt(subject.split(" ")[0]) : 0;
    }

    @Test
    @DisplayName("A temporary failure is retried; a permanent one is not, and is counted")
    void retries() throws Exception {
        DeliveryRules rules = new DeliveryRules(false, LONG, 10, LONG);
        MemoryChannel flaky = new MemoryChannel("flaky", rules);
        flaky.behaviour = () -> {
            if (flaky.attempts.size() == 1) {
                throw AlertDeliveryException.temporary("Later.", Duration.ofMillis(20));
            }
        };
        MemoryChannel broken = new MemoryChannel("broken", rules);
        broken.behaviour = () -> {
            throw AlertDeliveryException.permanent("Refused.");
        };
        AlertService service = service(flaky, broken);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));
        await(() -> flaky.sent.size() == 1 && service.status().get(1).failed() == 1);
        assertEquals(2, flaky.attempts.size());
        assertEquals(1, broken.attempts.size());
        assertEquals("Refused.", service.status().get(1).lastError());
        assertEquals(0, service.status().get(0).failed());
    }

    @Test
    @DisplayName("After a long wait asked for by the service nothing is sent early, and the alerts arrive afterwards")
    void longWait() throws Exception {
        MemoryChannel chat = new MemoryChannel("chat", new DeliveryRules(false, Duration.ofMillis(100), 10, LONG));
        List<Long> times = new CopyOnWriteArrayList<>();
        Duration wait = Duration.ofSeconds(2);
        chat.behaviour = () -> {
            times.add(System.nanoTime());
            if (times.size() == 1) {
                throw AlertDeliveryException.temporary("Limited.", wait);
            }
        };
        AlertService service = service(chat);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/one"));
        await(() -> times.size() == 1);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/two"));
        await(() -> chat.sent.size() == 2);
        assertTrue(times.get(1) - times.get(0) >= wait.toNanos());
        assertEquals(0, service.status().get(0).failed());
    }

    @Test
    @DisplayName("A wait longer than the worker may pause: one attempt only, and the alert is kept, not counted as lost")
    void veryLongWait() throws Exception {
        MemoryChannel chat = new MemoryChannel("chat", new DeliveryRules(false, Duration.ofMillis(50), 10, LONG));
        chat.behaviour = () -> {
            throw AlertDeliveryException.temporary("Limited.", Duration.ofMinutes(10));
        };
        AlertService service = service(chat);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/one"));
        await(() -> service.status().get(0).lastError() != null);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/two"));
        Thread.sleep(800);
        assertEquals(1, chat.attempts.size());
        assertEquals(0, service.status().get(0).failed());
    }

    @Test
    @DisplayName("Without a given wait a temporary failure is tried three times")
    void threeAttempts() throws Exception {
        MemoryChannel flaky = new MemoryChannel("flaky", new DeliveryRules(false, LONG, 10, LONG));
        flaky.behaviour = () -> {
            if (flaky.attempts.size() < 3) {
                throw AlertDeliveryException.temporary("Later.");
            }
        };
        AlertService service = service(flaky);
        service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));
        await(() -> flaky.sent.size() == 1);
        assertEquals(3, flaky.attempts.size());
    }

    @Test
    @DisplayName("Only a public HTTPS address becomes a link")
    void consoleLink() {
        assertEquals("https://shield.example.com", AlertFormatter.publicUrl(" https://shield.example.com/ "));
        assertEquals("https://8.8.8.8:8443/x", AlertFormatter.publicUrl("https://8.8.8.8:8443/x"));
        for (String url : new String[] {null, "", "http://shield.example.com", "https://localhost:3000", "https://console",
                "https://127.0.0.1", "https://192.168.1.5", "https://10.0.0.2", "https://[::1]", "https://nas.local",
                "https://user:pw@shield.example.com", "https://shield.example.com/?t=1", "javascript:alert(1)", "https://a b"}) {
            assertNull(AlertFormatter.publicUrl(url), url);
        }
        String linked = new AlertFormatter("https://shield.example.com").single(event(AlertType.HELD_FOR_REVIEW, "/x")).body();
        assertTrue(linked.endsWith("\nReviews: https://shield.example.com/reviews"), linked);
        assertTrue(new AlertFormatter(null).single(event(AlertType.DENIED, "/x")).body()
                .endsWith("\nOpen Activity in the AgentShield console"));
    }

    @Test
    @DisplayName("A channel that is off gets nothing; what is waiting is sent at shutdown")
    void offAndShutdown() throws Exception {
        MemoryChannel off = new MemoryChannel("off", new DeliveryRules(false, LONG, 10, LONG));
        off.enabled = false;
        MemoryChannel email = new MemoryChannel("email", new DeliveryRules(true, LONG, 10, LONG));
        AlertService service = service(off, email);
        service.onAlert(event(AlertType.DENIED, "/d"));
        service.stop();
        assertEquals(1, email.sent.size());
        assertTrue(off.attempts.isEmpty());
        assertEquals(AlertChannelStatus.State.OFF, service.status().get(0).state());
    }

    @Test
    @DisplayName("Mail server down, silent or refusing the password: the other channel still delivers")
    void mailDownOtherChannelWorks(@TempDir Path directory) throws Exception {
        Certificate certificate = Certificate.create(directory, "dns:localhost");
        try (FakeSmtpServer silent = new FakeSmtpServer(Mode.SILENT, certificate);
             FakeSmtpServer refusing = new FakeSmtpServer(Mode.NORMAL, certificate)) {
            EmailAlertChannel timingOut = EmailAlertChannelTest.channel(silent, FakeSmtpServer.PASSWORD,
                    certificate.trustingClient());
            EmailAlertChannel wrongPassword = EmailAlertChannelTest.channel(refusing, "wrong-password",
                    certificate.trustingClient());
            MemoryChannel chat = new MemoryChannel("chat", new DeliveryRules(false, LONG, 10, LONG));
            AlertService service = service(timingOut, wrongPassword, chat);
            service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));
            await(() -> chat.sent.size() == 1);
            await(() -> service.status().get(0).lastError() != null && service.status().get(1).lastError() != null);
            assertEquals("The mail server did not answer in time.", service.status().get(0).lastError());
            assertEquals("The mail server refused the sender address or app password.",
                    service.status().get(1).lastError());
        }
    }

    @Test
    @DisplayName("The other way round: email still delivers, over real SMTP, while the first channel fails")
    void emailWorksWhileOtherIsDown(@TempDir Path directory) throws Exception {
        Certificate certificate = Certificate.create(directory, "dns:localhost");
        try (FakeSmtpServer server = new FakeSmtpServer(Mode.NORMAL, certificate)) {
            MemoryChannel down = new MemoryChannel("down", new DeliveryRules(false, LONG, 10, LONG));
            down.behaviour = () -> {
                throw new IllegalStateException("bug in a channel");
            };
            AlertService service = service(down, EmailAlertChannelTest.channel(server, FakeSmtpServer.PASSWORD,
                    certificate.trustingClient()));
            service.onAlert(event(AlertType.HELD_FOR_REVIEW, "/held"));
            await(() -> server.messages.size() == 1);
            assertTrue(server.messages.get(0).contains("Subject: [AgentShield] REVIEW needed: bot\n"));
            await(() -> service.status().get(0).failed() == 1);
        }
    }
}
