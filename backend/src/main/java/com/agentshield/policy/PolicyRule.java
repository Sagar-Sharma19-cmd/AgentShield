package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;

import java.util.Set;

/**
 * One compiled, immutable policy rule. A null {@code actions}, {@code tools} or {@code resource} means "any".
 * Tool names are compared exactly (they are registry identifiers); the resource is compared lower-cased.
 * The default rule is a PolicyRule with id {@value CompiledPolicy#DEFAULT_RULE_ID} and no conditions.
 */
public record PolicyRule(String id,
                         String description,
                         Set<ActionType> actions,
                         Set<String> tools,
                         ResourceMatcher resource,
                         DecisionType decision,
                         int riskScore,
                         ResourceSensitivity resourceSensitivity,
                         String reason) {

    public PolicyRule {
        actions = actions == null ? null : Set.copyOf(actions);
        tools = tools == null ? null : Set.copyOf(tools);
    }

    boolean matches(ActionType action, String tool, String lowerCaseResource) {
        if (actions != null && (action == null || !actions.contains(action))) {
            return false;
        }
        if (tools != null && (tool == null || !tools.contains(tool))) {
            return false;
        }
        return resource == null || resource.matches(lowerCaseResource);
    }
}
