package com.agentshield.dto;

import com.agentshield.policy.ActivationKind;
import com.agentshield.policy.PolicyActivation;

import java.time.Instant;
import java.util.UUID;

/**
 * One row of the activation history. {@code fromVersion} is null for the seed. {@code activatedByOperatorId} is null
 * when the admin key was used (activatedBy is then a typed label) and on rows written before V18.
 */
public record PolicyActivationEntry(Integer fromVersion, int toVersion, ActivationKind kind, String activatedBy,
                                    UUID activatedByOperatorId, Instant activatedAt) {

    public static PolicyActivationEntry from(PolicyActivation a) {
        return new PolicyActivationEntry(a.getFromVersion(), a.getToVersion(), a.getKind(), a.getActivatedBy(),
                a.getActivatedByOperatorId(), a.getActivatedAt());
    }
}
