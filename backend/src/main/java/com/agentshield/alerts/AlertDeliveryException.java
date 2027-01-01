package com.agentshield.alerts;

import java.time.Duration;

/**
 * A failed delivery. The message is written by AgentShield and is shown in the console and the log. The library's own
 * exception is deliberately not kept as the cause: its text can hold a bot token (in a URL) or a mail address.
 */
public class AlertDeliveryException extends Exception {

    private final boolean retryable;
    private final Duration retryAfter;

    private AlertDeliveryException(String message, boolean retryable, Duration retryAfter) {
        super(message);
        this.retryable = retryable;
        this.retryAfter = retryAfter;
    }

    /** Trying again will not help (wrong password, refused recipient, no encryption). */
    public static AlertDeliveryException permanent(String message) {
        return new AlertDeliveryException(message, false, null);
    }

    public static AlertDeliveryException temporary(String message) {
        return new AlertDeliveryException(message, true, null);
    }

    /** The service said how long to wait. Nothing is sent to it before then. */
    public static AlertDeliveryException temporary(String message, Duration retryAfter) {
        return new AlertDeliveryException(message, true, retryAfter);
    }

    public boolean retryable() {
        return retryable;
    }

    /** How long the service asked to wait, or null when it did not say. */
    public Duration retryAfter() {
        return retryAfter;
    }
}
