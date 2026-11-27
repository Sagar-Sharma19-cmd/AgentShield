package com.agentshield.policy;

import java.util.Comparator;
import java.util.List;

/** The policy document is not valid. Answered as 422 with every error and its line number. */
public class PolicyValidationException extends RuntimeException {

    private final transient List<PolicyValidationError> errors;

    public PolicyValidationException(List<PolicyValidationError> errors) {
        super("Policy is not valid: " + errors.size() + " error(s).");
        // Ordered by line (document-level errors without a line first), so the list reads top to bottom.
        this.errors = errors.stream()
                .sorted(Comparator.comparing(PolicyValidationError::line, Comparator.nullsFirst(Comparator.naturalOrder())))
                .toList();
    }

    public List<PolicyValidationError> errors() {
        return errors;
    }
}
