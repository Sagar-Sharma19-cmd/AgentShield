package com.agentshield.policy;

import java.util.UUID;

/**
 * Who is changing a policy. {@code operatorId} is the signed-in operator, or null for the shared admin key, in which
 * case {@code label} is only what the caller typed.
 */
public record PolicyActor(String label, UUID operatorId) {

    public boolean isOperator() {
        return operatorId != null;
    }
}
