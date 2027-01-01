package com.agentshield.alerts;

import java.time.Instant;

/**
 * One channel in GET /api/v1/alerts. Never holds a credential; {@code recipient} is masked.
 *
 * @param state     ON, OFF, or MISCONFIGURED (switched on but it cannot send, see {@code problem})
 * @param sent      messages delivered since the backend started (tests included)
 * @param failed    alerts that could not be delivered since the backend started
 * @param lastError the last failure, in AgentShield's own words
 */
public record AlertChannelStatus(String id, String name, State state, String recipient, String problem,
                                 Instant lastSentAt, Instant lastFailureAt, String lastError, long sent, long failed) {

    public enum State {
        ON, OFF, MISCONFIGURED
    }
}
