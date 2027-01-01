package com.agentshield.dto;

import com.agentshield.inspection.Finding;
import com.agentshield.inspection.InspectionVerdict;
import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;
import com.agentshield.policy.PolicyInvariants;

import java.util.List;

/**
 * Dry-run result of POST /api/v1/policies/{version}/test. Nothing is written: no audit row, no review, no token.
 * {@code activeVersion} is the version the gateway enforces now (0 = the bundled fail-safe default).
 * Results are in request order ({@code index}); the resource is not echoed back. {@code sha256} is the text that was
 * tested, so a client can tell whether a result still applies to the draft.
 */
public record PolicyTestResponse(int version, int activeVersion, List<Result> results, boolean invariantsPassed,
                                 List<PolicyInvariants.Result> invariants, String sha256) {

    /**
     * {@code comparison} is SAME when the active version gives the same decision, score, sensitivity and reason,
     * else CHANGED. {@code inspectionVerdict}/{@code inspectionFindings} are what content inspection (a separate
     * step before policy) would say about the resource and arguments: a DENY there means the gateway would deny
     * before policy runs. Findings are redacted.
     */
    public record Result(int index, ActionType action, String tool,
                         DecisionType decision, String ruleId, int riskScore, ResourceSensitivity resourceSensitivity,
                         String reason,
                         DecisionType activeDecision, String activeRuleId, int activeRiskScore, String comparison,
                         InspectionVerdict inspectionVerdict, List<Finding> inspectionFindings,
                         ResourceSensitivity activeResourceSensitivity, String activeReason) {
    }
}
