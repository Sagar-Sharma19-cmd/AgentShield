package com.agentshield.alerts;

/**
 * One way to deliver alerts. To add another, implement this and register it as a bean in {@link AlertConfig}: the
 * grouping, limits, retries, status, test button and isolation from other channels come from {@link ChannelWorker} and
 * {@link AlertService}.
 */
public interface AlertChannel {

    /** Short id used in the API path and the logs, for example {@code email}. */
    String id();

    /** Name shown to people. */
    String name();

    /** Whether the operator switched this channel on. */
    boolean enabled();

    /** Why an enabled channel cannot send (names settings, never their values), or null when it is ready. */
    String problem();

    /** The recipient, masked. Null when it is not configured. */
    String maskedRecipient();

    DeliveryRules rules();

    /**
     * Delivers one message on the calling thread, with its own short timeouts.
     *
     * @throws AlertDeliveryException with a message that is safe to show: no credentials, address or server text
     */
    void send(AlertMessage message) throws AlertDeliveryException;

    default boolean ready() {
        return enabled() && problem() == null;
    }
}
