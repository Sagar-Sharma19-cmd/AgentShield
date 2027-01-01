package com.agentshield.dto;

import com.agentshield.policy.PolicyRuleView;
import com.agentshield.policy.PolicyStatus;
import com.agentshield.policy.PolicyVersion;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A policy version. {@code inForce} is true for the version the gateway is enforcing right now (its compiled snapshot
 * is installed).
 *
 * The operator ids are null when the admin key was used (the name is then a typed label) and on versions written
 * before V18. {@code yaml}, {@code rules}, {@code defaultRule} and {@code activationBlockedReason} are null in the list
 * view. {@code rules} is also null if the stored text no longer parses.
 *
 * @param activationBlockedReason why the CALLER may not activate this version under the four-eyes rule; null when the
 *                                rule does not stop them (the role check is separate)
 */
public record PolicyVersionResponse(int version, PolicyStatus status, String sha256, String note, String createdBy,
                                    Instant createdAt, Instant updatedAt, Instant activatedAt, boolean inForce,
                                    String yaml, UUID createdByOperatorId, String lastEditedBy,
                                    UUID lastEditedByOperatorId, Instant lastEditedAt, List<PolicyRuleView> rules,
                                    PolicyRuleView defaultRule, String activationBlockedReason) {

    public static PolicyVersionResponse summary(PolicyVersion v, boolean inForce) {
        return of(v, inForce, null, null, null, null);
    }

    public static PolicyVersionResponse full(PolicyVersion v, boolean inForce, List<PolicyRuleView> rules,
                                             PolicyRuleView defaultRule, String activationBlockedReason) {
        return of(v, inForce, v.getYaml(), rules, defaultRule, activationBlockedReason);
    }

    private static PolicyVersionResponse of(PolicyVersion v, boolean inForce, String yaml, List<PolicyRuleView> rules,
                                            PolicyRuleView defaultRule, String activationBlockedReason) {
        return new PolicyVersionResponse(v.getVersion(), v.getStatus(), v.getSha256(), v.getNote(), v.getCreatedBy(),
                v.getCreatedAt(), v.getUpdatedAt(), v.getActivatedAt(), inForce, yaml, v.getCreatedByOperatorId(),
                v.getLastEditedBy(), v.getLastEditedByOperatorId(), v.getLastEditedAt(), rules, defaultRule,
                activationBlockedReason);
    }
}
