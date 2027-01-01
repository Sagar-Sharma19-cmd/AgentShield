package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;

import java.util.List;

/**
 * One rule as the console shows it: what the parser understood, not the YAML text. A null {@code actions},
 * {@code tools} or {@code resource} means "any". Patterns are lower-cased, as they are matched.
 */
public record PolicyRuleView(String id, String description, List<ActionType> actions, List<String> tools,
                             ResourceView resource, DecisionType decision, int riskScore,
                             ResourceSensitivity resourceSensitivity, String reason) {

    public record ResourceView(List<String> contains, List<String> startsWith, List<String> endsWith, List<String> glob) {
    }

    static PolicyRuleView from(PolicyRule rule) {
        ResourceMatcher resource = rule.resource();
        return new PolicyRuleView(rule.id(), rule.description(),
                rule.actions() == null ? null : rule.actions().stream().sorted().toList(),
                rule.tools() == null ? null : rule.tools().stream().sorted().toList(),
                resource == null ? null : new ResourceView(resource.contains(), resource.startsWith(),
                        resource.endsWith(), resource.globs().stream().map(GlobPattern::source).toList()),
                rule.decision(), rule.riskScore(), rule.resourceSensitivity(), rule.reason());
    }

    static List<PolicyRuleView> from(CompiledPolicy policy) {
        return policy.rules().stream().map(PolicyRuleView::from).toList();
    }
}
