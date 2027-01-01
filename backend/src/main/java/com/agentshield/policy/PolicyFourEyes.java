package com.agentshield.policy;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The optional four-eyes rule: whoever created or last edited a policy version cannot activate it; another signed-in
 * admin must. Off by default (agentshield.policy.four-eyes.enabled). Operator ids are compared, never typed labels.
 *
 * The admin key is shared, so it cannot show that a second person is involved. While the rule is on it therefore
 * cannot activate anything, and a draft it wrote must first be copied by a signed-in admin. Rollback is never
 * restricted: one admin, or the admin key, can always undo a bad policy.
 *
 * Limitation: an admin can create a second admin account and use it. That is recorded in the admin log, not prevented.
 */
@Component
public class PolicyFourEyes {

    private final boolean enabled;

    public PolicyFourEyes(@Value("${agentshield.policy.four-eyes.enabled:false}") boolean enabled) {
        this.enabled = enabled;
    }

    public boolean enabled() {
        return enabled;
    }

    /** Why {@code actor} may not activate {@code version}, or null when they may. */
    String blockedReason(PolicyVersion version, PolicyActor actor) {
        if (!enabled) {
            return null;
        }
        if (!actor.isOperator()) {
            return "Four-eyes rule: the admin key is shared and does not show who is using it, so it cannot activate a "
                    + "policy. Sign in as an admin who did not write this version. Rollback still works with the key.";
        }
        if (actor.operatorId().equals(version.getCreatedByOperatorId())) {
            return "Four-eyes rule: you created version " + version.getVersion() + ". Another admin must activate it.";
        }
        if (actor.operatorId().equals(version.getLastEditedByOperatorId())) {
            return "Four-eyes rule: you last edited version " + version.getVersion() + ". Another admin must activate it.";
        }
        // An ARCHIVED version without a known author (the seed, or one from before V18) has already been in force.
        boolean editorUnknown = version.getLastEditedBy() != null && version.getLastEditedByOperatorId() == null;
        if (version.getStatus() == PolicyStatus.DRAFT && (version.getCreatedByOperatorId() == null || editorUnknown)) {
            return "Four-eyes rule: version " + version.getVersion() + " was created or last edited with the admin key, or "
                    + "before operators were recorded, so its author is not known. Copy it to a new draft while signed in; "
                    + "another admin can then activate the copy.";
        }
        return null;
    }
}
