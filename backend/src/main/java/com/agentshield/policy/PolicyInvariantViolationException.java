package com.agentshield.policy;

import java.util.List;

/** Activation or rollback refused because the policy breaks a guard-rail invariant. Answered as 422. */
public class PolicyInvariantViolationException extends RuntimeException {

    private final transient List<PolicyInvariants.Result> results;

    public PolicyInvariantViolationException(int version, List<PolicyInvariants.Result> results) {
        super("Policy version " + version + " breaks "
                + results.stream().filter(r -> !r.passed()).count() + " invariant(s) and cannot be activated.");
        this.results = List.copyOf(results);
    }

    public List<PolicyInvariants.Result> results() {
        return results;
    }
}
