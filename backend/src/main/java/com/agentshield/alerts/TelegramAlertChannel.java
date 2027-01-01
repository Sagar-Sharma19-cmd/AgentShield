package com.agentshield.alerts;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

/**
 * Telegram Bot API ({@code sendMessage}) over HTTPS. Plain text: no parse mode, so agent-supplied text is never markup,
 * and no link previews, so Telegram does not fetch a link an agent supplied. The bot token is part of the request URL,
 * so neither the URL nor an exception that could quote it is ever logged or returned. Redirects are never followed.
 */
final class TelegramAlertChannel implements AlertChannel {

    static final String API = "https://api.telegram.org";
    static final int MAX_LENGTH = 4096;

    private static final Pattern TOKEN = Pattern.compile("[0-9]{5,20}:[A-Za-z0-9_-]{30,80}");
    private static final Pattern CHAT = Pattern.compile("-?[0-9]{1,20}");
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);
    private static final ObjectMapper JSON = new ObjectMapper();

    private final boolean enabled;
    private final String botToken;
    private final String chatId;
    private final DeliveryRules rules;
    private final String api;
    private final Duration timeout;
    /** Set by a 429: no request is made before this System.nanoTime(). */
    private volatile Long blockedUntil;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    TelegramAlertChannel(boolean enabled, String botToken, String chatId, DeliveryRules rules) {
        this(enabled, botToken, chatId, rules, API, Duration.ofSeconds(10));
    }

    /** Tests only: another API address and timeout. */
    TelegramAlertChannel(boolean enabled, String botToken, String chatId, DeliveryRules rules, String api,
                         Duration timeout) {
        this.enabled = enabled;
        this.botToken = botToken.trim();
        this.chatId = chatId.trim();
        this.rules = rules;
        this.api = api;
        this.timeout = timeout;
    }

    @Override
    public String id() {
        return "telegram";
    }

    @Override
    public String name() {
        return "Telegram";
    }

    @Override
    public boolean enabled() {
        return enabled;
    }

    @Override
    public String problem() {
        if (!TOKEN.matcher(botToken).matches()) {
            return "AGENTSHIELD_ALERTS_TELEGRAM_BOT_TOKEN is missing or not a bot token.";
        }
        if (!CHAT.matcher(chatId).matches()) {
            return "AGENTSHIELD_ALERTS_TELEGRAM_CHAT_ID is missing or not a numeric chat id.";
        }
        return null;
    }

    @Override
    public String maskedRecipient() {
        if (chatId.isEmpty()) {
            return null;
        }
        return "chat •••" + (chatId.length() > 6 ? chatId.substring(chatId.length() - 3) : "");
    }

    @Override
    public DeliveryRules rules() {
        return rules;
    }

    @Override
    public void send(AlertMessage message) throws AlertDeliveryException {
        if (problem() != null) {
            throw AlertDeliveryException.permanent("Telegram is not set up.");
        }
        Long until = blockedUntil;
        long left = until == null ? 0 : until - System.nanoTime();
        if (left > 0) {
            throw AlertDeliveryException.temporary("Telegram is limiting messages.", Duration.ofNanos(left));
        }
        HttpResponse<String> response = post(shorten(message.subject() + "\n\n" + message.body()));
        int status = response.statusCode();
        if (status == 200) {
            return;
        }
        switch (status) {
            case 401, 404 -> throw AlertDeliveryException.permanent("Telegram refused the bot token.");
            case 400, 403 -> throw AlertDeliveryException.permanent(
                    "Telegram refused the chat. Check the chat id and send /start to the bot.");
            case 429 -> {
                Duration wait = retryAfter(response.body());
                blockedUntil = System.nanoTime() + wait.toNanos();
                throw AlertDeliveryException.temporary("Telegram is limiting messages.", wait);
            }
            default -> throw AlertDeliveryException.temporary("Telegram answered with HTTP " + status + ".");
        }
    }

    private HttpResponse<String> post(String text) throws AlertDeliveryException {
        CompletableFuture<HttpResponse<String>> call = null;
        try {
            String json = JSON.writeValueAsString(Map.of("chat_id", chatId, "text", text,
                    "link_preview_options", Map.of("is_disabled", true)));
            HttpRequest request = HttpRequest.newBuilder(URI.create(api + "/bot" + botToken + "/sendMessage"))
                    .timeout(timeout)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
            call = http.sendAsync(request, HttpResponse.BodyHandlers.ofString());
            // The request's own timeout ends at the response headers; this one also covers a stalled body.
            return call.get(timeout.toMillis() + 500, TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            throw AlertDeliveryException.temporary("Telegram did not answer in time.");
        } catch (ExecutionException e) {
            throw AlertDeliveryException.temporary(e.getCause() instanceof java.net.http.HttpTimeoutException
                    ? "Telegram did not answer in time." : "Could not connect to Telegram.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw AlertDeliveryException.permanent("Sending was interrupted.");
        } catch (IOException e) {
            throw AlertDeliveryException.permanent("The alert could not be written.");
        } finally {
            if (call != null) {
                call.cancel(true);
            }
        }
    }

    private static Duration retryAfter(String body) {
        long seconds = 5;
        try {
            JsonNode value = JSON.readTree(body).path("parameters").path("retry_after");
            seconds = Math.max(1, value.asLong(seconds));
        } catch (IOException e) {
            // Keep the default.
        }
        // A day is far above what Telegram asks for; it only keeps the arithmetic safe.
        return Duration.ofSeconds(Math.min(seconds, Duration.ofDays(1).toSeconds()));
    }

    private static String shorten(String text) {
        if (text.length() <= MAX_LENGTH) {
            return text;
        }
        int end = MAX_LENGTH - 1;
        return text.substring(0, Character.isHighSurrogate(text.charAt(end - 1)) ? end - 1 : end) + "…";
    }
}
