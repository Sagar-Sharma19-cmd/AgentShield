package com.agentshield.alerts;

import com.agentshield.dto.EvaluationRequest;
import com.agentshield.model.DecisionType;
import com.agentshield.security.AuthenticatedAgent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Turns a gateway outcome into a redacted {@link AlertEvent} and publishes it in the caller's transaction.
 * {@link AlertService} receives it only after that transaction commits. Nothing here sends anything or ever throws,
 * so alerts cannot change, delay or fail a decision.
 */
@Component
public class AlertPublisher {

    private static final Logger log = LoggerFactory.getLogger(AlertPublisher.class);

    static final int MAX_NAME = 100;
    static final int MAX_RESOURCE = 200;
    static final int MAX_REASON = 400;

    private final ApplicationEventPublisher events;
    private final boolean active;

    public AlertPublisher(ApplicationEventPublisher events, List<AlertChannel> channels) {
        this.events = events;
        this.active = channels.stream().anyMatch(AlertChannel::ready);
    }

    /** A gateway evaluation. ALLOW is not alerted. The review id and expiry are null unless it is held. */
    public void decision(EvaluationRequest request, AuthenticatedAgent caller, DecisionType decision, String reason,
                         int riskScore, Instant at, UUID reviewId, Instant expiresAt) {
        if (decision == DecisionType.ALLOW) {
            return;
        }
        publish(decision == DecisionType.REVIEW ? AlertType.HELD_FOR_REVIEW : AlertType.DENIED,
                caller == null ? "unknown agent" : caller.name(), request.getTool(), String.valueOf(request.getAction()),
                request.getResource(), reason, riskScore, at, reviewId, expiresAt);
    }

    /** An output inspection. Alerted when the output was withheld, or a possible prompt injection was redacted from it. */
    public void output(String agent, String tool, DecisionType decision, boolean promptInjection, String reason,
                       int riskScore, Instant at) {
        if (decision != DecisionType.DENY && !promptInjection) {
            return;
        }
        publish(decision == DecisionType.DENY ? AlertType.OUTPUT_WITHHELD : AlertType.INJECTION_REDACTED,
                agent, tool, "READ", "output:" + tool, reason, riskScore, at, null, null);
    }

    private void publish(AlertType type, String agent, String tool, String action, String resource, String reason,
                         int riskScore, Instant at, UUID reviewId, Instant expiresAt) {
        if (!active) {
            return;
        }
        try {
            events.publishEvent(new AlertEvent(type, AlertText.clean(agent, MAX_NAME), AlertText.clean(tool, MAX_NAME),
                    action, AlertText.clean(resource, MAX_RESOURCE), AlertText.clean(reason, MAX_REASON), riskScore,
                    at, reviewId, expiresAt));
        } catch (RuntimeException | StackOverflowError e) {
            // Only the type: a message could quote the request.
            log.warn("An alert could not be prepared ({}).", e.getClass().getSimpleName());
        }
    }
}
