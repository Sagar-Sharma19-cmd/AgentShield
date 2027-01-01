package com.agentshield.dto;

/**
 * What is in force now, and what the console needs to offer the right actions.
 *
 * @param inForceVersion   the version deciding gateway requests (0 = the bundled fail-safe default)
 * @param failSafe         true when the bundled default is in force because the database had no usable ACTIVE version
 * @param rollbackVersion  the version a rollback would restore now; null when there is none
 * @param fourEyesRequired agentshield.policy.four-eyes.enabled
 */
public record PolicyStateResponse(int inForceVersion, String inForceSha256, boolean failSafe, Integer rollbackVersion,
                                  boolean fourEyesRequired) {
}
