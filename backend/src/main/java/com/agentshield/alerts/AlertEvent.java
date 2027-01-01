package com.agentshield.alerts;

import java.time.Instant;
import java.util.UUID;

/**
 * One thing to alert about. Only {@link AlertPublisher} creates it from a request, and every text in it has already
 * been redacted and reduced to one line by {@link AlertText}. The request's arguments and tool output are never in it.
 *
 * @param agent     the VERIFIED agent's name, not the agentId it claimed
 * @param reviewId  the held review, null for other types
 * @param expiresAt when a held review expires, null for other types
 */
public record AlertEvent(AlertType type, String agent, String tool, String action, String resource, String reason,
                         int riskScore, Instant at, UUID reviewId, Instant expiresAt) {
}
