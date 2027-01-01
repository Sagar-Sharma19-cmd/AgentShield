package com.agentshield.dto;

import com.agentshield.policy.PolicyInvariants;
import com.agentshield.policy.PolicyRuleView;
import com.agentshield.policy.PolicyValidationError;

import java.util.List;

/**
 * Result of checking policy text without storing it. When {@code valid} is false only {@code errors} is filled;
 * otherwise the parsed rules and the invariant results are.
 */
public record PolicyValidateResponse(boolean valid, List<PolicyValidationError> errors, List<PolicyRuleView> rules,
                                     PolicyRuleView defaultRule, List<PolicyInvariants.Result> invariants) {
}
