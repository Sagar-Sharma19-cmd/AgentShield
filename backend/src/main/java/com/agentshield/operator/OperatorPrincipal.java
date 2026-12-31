package com.agentshield.operator;

import java.io.Serial;
import java.io.Serializable;
import java.util.UUID;

/**
 * Security principal of a signed-in operator, held in the server-side HTTP session. It carries no password or
 * hash. {@code OperatorSessionFilter} re-reads the operator on every request, so a role change or a disable takes
 * effect on the next request, not at the end of the session.
 */
public record OperatorPrincipal(UUID id, String email, String displayName, OperatorRole role) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    public static OperatorPrincipal of(Operator operator) {
        return new OperatorPrincipal(operator.getId(), operator.getEmail(), operator.getDisplayName(), operator.getRole());
    }
}
