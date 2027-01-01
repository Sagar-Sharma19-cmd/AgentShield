package com.agentshield.alerts;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Telegram delivery against a fake Bot API on localhost. */
class TelegramAlertChannelTest {

    // Made up, in the right shape.
    private static final String TOKEN = "123456789:" + "TEST-not-a-real-token-TEST-not-real";
    private static final DeliveryRules RULES = new DeliveryRules(false, Duration.ofMinutes(1), 10, Duration.ofMinutes(1));

    private final List<String> paths = new CopyOnWriteArrayList<>();
    private final List<String> bodies = new CopyOnWriteArrayList<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private HttpServer server;
    private volatile int status = 200;
    private volatile String answer = "{\"ok\":true}";
    private volatile boolean stall;
    private volatile String location;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0);
        server.setExecutor(executor);
        server.createContext("/", exchange -> {
            paths.add(exchange.getRequestURI().getPath());
            bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            if (location != null) {
                exchange.getResponseHeaders().add("Location", location);
            }
            byte[] out = answer.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, stall ? out.length + 10 : out.length);
            exchange.getResponseBody().write(out);
            exchange.getResponseBody().flush();
            if (!stall) {
                exchange.close();
            }
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
        executor.shutdownNow();
    }

    private TelegramAlertChannel channel() {
        return new TelegramAlertChannel(true, TOKEN, "-100123456789", RULES,
                "http://127.0.0.1:" + server.getAddress().getPort(), Duration.ofMillis(700));
    }

    private AlertDeliveryException failure() {
        AlertDeliveryException e = assertThrows(AlertDeliveryException.class,
                () -> channel().send(new AlertMessage("s", "b")));
        assertNull(e.getCause());
        assertFalse(e.getMessage().contains(TOKEN) || e.getMessage().contains("http:"), e.getMessage());
        return e;
    }

    @Test
    @DisplayName("Plain text with no parse mode and no link previews, cut to Telegram's limit")
    void success() throws Exception {
        channel().send(new AlertMessage("[AgentShield] DENY: bot", "<b>*x*</b> " + "y".repeat(5000)));
        assertEquals(List.of("/bot" + TOKEN + "/sendMessage"), paths);
        JsonNode body = new ObjectMapper().readTree(bodies.get(0));
        assertEquals("-100123456789", body.get("chat_id").asText());
        assertTrue(body.get("text").asText().startsWith("[AgentShield] DENY: bot\n\n<b>*x*</b> yyy"));
        assertEquals(TelegramAlertChannel.MAX_LENGTH, body.get("text").asText().length());
        assertNull(body.get("parse_mode"));
        assertTrue(body.get("link_preview_options").get("is_disabled").asBoolean());
    }

    @Test
    @DisplayName("Failures are worded by us and never hold the token")
    void failures() {
        status = 401;
        assertFalse(failure().retryable());
        status = 403;
        assertFalse(failure().retryable());
        status = 502;
        assertTrue(failure().retryable());
        status = 429;
        answer = "{\"ok\":false,\"parameters\":{\"retry_after\":7}}";
        assertEquals(Duration.ofSeconds(7), failure().retryAfter());
        answer = "{\"ok\":false,\"parameters\":{\"retry_after\":9999}}";
        assertEquals(Duration.ofSeconds(9999), failure().retryAfter());
        server.stop(0);
        assertEquals("Could not connect to Telegram.", failure().getMessage());
    }

    @Test
    @DisplayName("After a 429 no request at all is made until the wait is over")
    void rateLimited() throws Exception {
        TelegramAlertChannel channel = channel();
        AlertMessage message = new AlertMessage("s", "b");
        status = 429;
        answer = "{\"ok\":false,\"parameters\":{\"retry_after\":1}}";
        assertThrows(AlertDeliveryException.class, () -> channel.send(message));
        status = 200;
        AlertDeliveryException early = assertThrows(AlertDeliveryException.class, () -> channel.send(message));
        assertTrue(early.retryable() && early.retryAfter().toMillis() <= 1000);
        assertEquals(1, paths.size());
        Thread.sleep(1050);
        channel.send(message);
        assertEquals(2, paths.size());
    }

    @Test
    @DisplayName("A redirect is not followed, so the token never goes to another address")
    void redirect() {
        status = 302;
        location = "http://127.0.0.1:" + server.getAddress().getPort() + "/stolen";
        failure();
        assertEquals(1, paths.size());
    }

    @Test
    @DisplayName("An answer that stalls half-way still ends at the timeout")
    void stalledAnswer() {
        stall = true;
        long start = System.nanoTime();
        assertEquals("Telegram did not answer in time.", failure().getMessage());
        assertTrue(System.nanoTime() - start < Duration.ofSeconds(4).toNanos());
    }

    @Test
    @DisplayName("Settings are checked without echoing them, and the chat id is masked")
    void settings() {
        assertEquals("chat •••789", channel().maskedRecipient());
        assertNull(channel().problem());
        TelegramAlertChannel bad = new TelegramAlertChannel(true, "not-a-token/../x", "1", RULES);
        assertNotNull(bad.problem());
        assertFalse(bad.problem().contains("not-a-token"));
        assertNotNull(new TelegramAlertChannel(true, TOKEN, "", RULES).problem());
    }
}
