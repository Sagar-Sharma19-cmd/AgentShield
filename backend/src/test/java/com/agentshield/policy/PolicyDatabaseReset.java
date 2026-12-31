package com.agentshield.policy;

import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Test helper: puts the policy tables back to the V15 seed (version 1 ACTIVE, one seed activation) and reloads the
 * engine. The H2 test database is shared by every Spring context in the run, so a test that activates a policy must
 * call this afterwards, or later contexts would start with its policy.
 */
public final class PolicyDatabaseReset {

    private static final String SEED_ACTIVATION_ID = "00000000-0000-4000-8000-000000000016";

    private PolicyDatabaseReset() {
    }

    public static void reset(JdbcTemplate jdbc, PolicyService policyService) {
        jdbc.update("DELETE FROM policy_activations WHERE id <> ?", java.util.UUID.fromString(SEED_ACTIVATION_ID));
        jdbc.update("DELETE FROM policy_versions WHERE version <> 1");
        jdbc.update("UPDATE policy_versions SET status = 'ACTIVE' WHERE version = 1");
        policyService.loadActivePolicy();
    }
}
