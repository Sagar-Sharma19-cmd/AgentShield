package com.agentshield.policy;

import com.agentshield.dto.EvaluationRequest;
import com.agentshield.model.ActionType;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;

/**
 * An immutable, validated policy: an ordered rule list (first match wins) and a required default. Produced only
 * by {@link PolicyParser}. The engine swaps whole snapshots atomically, and a request is evaluated against one
 * snapshot, so no request can see a mix of two versions.
 */
public final class CompiledPolicy {

    /** Rule id recorded when no rule matched and the default decided. Reserved: no rule may use it. */
    public static final String DEFAULT_RULE_ID = "default";

    private final int version;
    private final String sha256;
    private final List<PolicyRule> rules;
    private final PolicyRule defaultRule;

    CompiledPolicy(int version, String sha256, List<PolicyRule> rules, PolicyRule defaultRule) {
        this.version = version;
        this.sha256 = sha256;
        this.rules = List.copyOf(rules);
        this.defaultRule = defaultRule;
    }

    public PolicyEvaluationResult evaluate(EvaluationRequest request) {
        return evaluate(request.getAction(), request.getTool(), request.getResource());
    }

    /**
     * Evaluates one request. The resource is lower-cased with Locale.ROOT (null is ""), exactly like the
     * original Java rules.
     */
    public PolicyEvaluationResult evaluate(ActionType action, String tool, String resource) {
        String lowerCaseResource = resource != null ? resource.toLowerCase(Locale.ROOT) : "";
        PolicyRule decided = defaultRule;
        for (PolicyRule rule : rules) {
            if (rule.matches(action, tool, lowerCaseResource)) {
                decided = rule;
                break;
            }
        }
        return PolicyEvaluationResult.builder()
                .decision(decided.decision())
                .reason(decided.reason())
                .riskScore(decided.riskScore())
                .resourceSensitivity(decided.resourceSensitivity())
                .ruleId(decided.id())
                .policyVersion(version)
                .build();
    }

    public int version() {
        return version;
    }

    public String sha256() {
        return sha256;
    }

    public List<PolicyRule> rules() {
        return rules;
    }

    public PolicyRule defaultRule() {
        return defaultRule;
    }

    /** Every tool name any rule is scoped to (the invariant check evaluates each of them). */
    Set<String> scopedTools() {
        Set<String> tools = new TreeSet<>();
        for (PolicyRule rule : rules) {
            if (rule.tools() != null) {
                tools.addAll(rule.tools());
            }
        }
        return tools;
    }
}
