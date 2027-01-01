package com.agentshield.dto;

import com.agentshield.policy.ActivationKind;
import com.agentshield.policy.PolicyInvariants;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Result of an activation or rollback: the new ACTIVE version, the one it replaced, and the invariant results.
 * {@code activatedByOperatorId} is null when the admin key was used.
 */
public record PolicyActivationResponse(int version, Integer previousVersion, ActivationKind kind, String activatedBy,
                                       Instant activatedAt, List<PolicyInvariants.Result> invariants,
                                       UUID activatedByOperatorId, String sha256) {
}
