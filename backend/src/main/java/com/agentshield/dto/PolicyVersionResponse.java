package com.agentshield.dto;

import com.agentshield.policy.PolicyStatus;
import com.agentshield.policy.PolicyVersion;

import java.time.Instant;

/**
 * A policy version. {@code yaml} is null in the list view. {@code inForce} is true for the version the gateway is
 * enforcing right now (its compiled snapshot is installed).
 */
public record PolicyVersionResponse(int version, PolicyStatus status, String sha256, String note, String createdBy,
                                    Instant createdAt, Instant updatedAt, Instant activatedAt, boolean inForce,
                                    String yaml) {

    public static PolicyVersionResponse summary(PolicyVersion v, boolean inForce) {
        return new PolicyVersionResponse(v.getVersion(), v.getStatus(), v.getSha256(), v.getNote(), v.getCreatedBy(),
                v.getCreatedAt(), v.getUpdatedAt(), v.getActivatedAt(), inForce, null);
    }

    public static PolicyVersionResponse full(PolicyVersion v, boolean inForce) {
        return new PolicyVersionResponse(v.getVersion(), v.getStatus(), v.getSha256(), v.getNote(), v.getCreatedBy(),
                v.getCreatedAt(), v.getUpdatedAt(), v.getActivatedAt(), inForce, v.getYaml());
    }
}
