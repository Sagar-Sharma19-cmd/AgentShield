package com.agentshield.dto;

import com.agentshield.policy.PolicyInvariants;
import com.agentshield.policy.PolicyValidationError;

import java.time.Instant;
import java.util.List;

/**
 * 422 body for the policy API: validation errors (each with its line number), or the invariant results when
 * activation/rollback is refused. Exactly one of the two lists is non-empty.
 */
public record PolicyErrorResponse(Instant timestamp, int status, String error, String message,
                                  List<PolicyValidationError> errors, List<PolicyInvariants.Result> invariants) {
}
