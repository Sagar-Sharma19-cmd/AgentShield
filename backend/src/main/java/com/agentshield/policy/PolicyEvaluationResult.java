package com.agentshield.policy;

import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;

/**
 * Result produced by PolicyEngine evaluation.
 *
 * {@code ruleId} and {@code policyVersion} (P1) name the policy rule that decided and the policy version it came
 * from ("default" when no rule matched). Both are null on results the policy did not produce: authorization and
 * content-inspection denials, and output inspection.
 */
public class PolicyEvaluationResult {

    private DecisionType decision;
    private String reason;
    private int riskScore;
    private ResourceSensitivity resourceSensitivity;
    private String ruleId;
    private Integer policyVersion;

    public PolicyEvaluationResult() {
    }

    public PolicyEvaluationResult(DecisionType decision, String reason, int riskScore, ResourceSensitivity resourceSensitivity) {
        this.decision = decision;
        this.reason = reason;
        this.riskScore = riskScore;
        this.resourceSensitivity = resourceSensitivity;
    }

    public PolicyEvaluationResult(DecisionType decision, String reason, int riskScore, ResourceSensitivity resourceSensitivity,
                                  String ruleId, Integer policyVersion) {
        this(decision, reason, riskScore, resourceSensitivity);
        this.ruleId = ruleId;
        this.policyVersion = policyVersion;
    }

    public DecisionType getDecision() {
        return decision;
    }

    public void setDecision(DecisionType decision) {
        this.decision = decision;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }

    public int getRiskScore() {
        return riskScore;
    }

    public void setRiskScore(int riskScore) {
        this.riskScore = riskScore;
    }

    public ResourceSensitivity getResourceSensitivity() {
        return resourceSensitivity;
    }

    public void setResourceSensitivity(ResourceSensitivity resourceSensitivity) {
        this.resourceSensitivity = resourceSensitivity;
    }

    /** The policy rule that decided, "default" when none matched; null when the policy did not decide. */
    public String getRuleId() {
        return ruleId;
    }

    public void setRuleId(String ruleId) {
        this.ruleId = ruleId;
    }

    /** The policy version that decided (0 = the bundled fail-safe default); null when the policy did not decide. */
    public Integer getPolicyVersion() {
        return policyVersion;
    }

    public void setPolicyVersion(Integer policyVersion) {
        this.policyVersion = policyVersion;
    }

    public static Builder builder() {
        return new Builder();
    }

    /** A builder pre-filled with this result, so an escalation keeps the deciding rule and version. */
    public Builder toBuilder() {
        return new Builder().decision(decision).reason(reason).riskScore(riskScore)
                .resourceSensitivity(resourceSensitivity).ruleId(ruleId).policyVersion(policyVersion);
    }

    public static class Builder {
        private DecisionType decision;
        private String reason;
        private int riskScore;
        private ResourceSensitivity resourceSensitivity;
        private String ruleId;
        private Integer policyVersion;

        public Builder decision(DecisionType decision) {
            this.decision = decision;
            return this;
        }

        public Builder reason(String reason) {
            this.reason = reason;
            return this;
        }

        public Builder riskScore(int riskScore) {
            this.riskScore = riskScore;
            return this;
        }

        public Builder resourceSensitivity(ResourceSensitivity resourceSensitivity) {
            this.resourceSensitivity = resourceSensitivity;
            return this;
        }

        public Builder ruleId(String ruleId) {
            this.ruleId = ruleId;
            return this;
        }

        public Builder policyVersion(Integer policyVersion) {
            this.policyVersion = policyVersion;
            return this;
        }

        public PolicyEvaluationResult build() {
            return new PolicyEvaluationResult(decision, reason, riskScore, resourceSensitivity, ruleId, policyVersion);
        }
    }
}
