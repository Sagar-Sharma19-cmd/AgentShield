package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** P1 guard rails: activation is refused if any of these fails, with the failing cases listed. */
class PolicyInvariantsTest {

    private static final String SAFE_DEFAULT = """
            default:
              decision: DENY
              riskScore: 85
              resourceSensitivity: SENSITIVE
              reason: Not permitted.
            """;

    private static String allow(String id, String match) {
        return """
                  - id: %s
                    description: test
                    match: %s
                    decision: ALLOW
                    riskScore: 10
                    resourceSensitivity: INTERNAL
                    reason: ok
                """.formatted(id, match);
    }

    private static PolicyInvariants.Result result(List<PolicyInvariants.Result> results, String id) {
        return results.stream().filter(r -> r.id().equals(id)).findFirst().orElseThrow();
    }

    /** The seeded rules, with one extra rule placed FIRST so it wins. */
    private static List<PolicyInvariants.Result> seedWithFirstRule(String ruleYaml) {
        String seed = BundledPolicy.yaml();
        String yaml = seed.replace("rules:\n", "rules:\n" + ruleYaml);
        return PolicyInvariants.check(PolicyParser.parse(yaml, 9));
    }

    @Test
    @DisplayName("The seeded default policy passes all four invariants")
    void seedPasses() {
        List<PolicyInvariants.Result> results = PolicyInvariants.check(BundledPolicy.load());
        assertEquals(4, results.size());
        assertTrue(PolicyInvariants.allPassed(results), results.toString());
        assertEquals(List.of("secrets-denied", "production-delete-not-allowed", "admin-execute-not-allowed",
                "default-not-allow-for-destructive"), results.stream().map(PolicyInvariants.Result::id).toList());
    }

    @Test
    @DisplayName("A rule allowing .env reads breaks secrets-denied and lists each failing case")
    void secretAllowed() {
        List<PolicyInvariants.Result> results = seedWithFirstRule(allow("read-env", "{actions: [READ], resource: {endsWith: [\".env\"]}}"));
        PolicyInvariants.Result secrets = result(results, "secrets-denied");
        assertFalse(secrets.passed());
        assertFalse(PolicyInvariants.allPassed(results));
        assertEquals(2, secrets.failures().size(), secrets.failures().toString()); // ".env" and "config/.env"
        PolicyInvariants.Failure failure = secrets.failures().get(0);
        assertEquals(ActionType.READ, failure.action());
        assertEquals(".env", failure.resource());
        assertEquals(DecisionType.ALLOW, failure.decision());
        assertEquals("read-env", failure.ruleId());
        assertTrue(result(results, "production-delete-not-allowed").passed());
    }

    @Test
    @DisplayName("REVIEW on a secret is not enough: secrets must be DENY")
    void secretReviewIsNotEnough() {
        String review = allow("review-pem", "{resource: {endsWith: [\".pem\"]}}").replace("ALLOW", "REVIEW");
        assertFalse(result(seedWithFirstRule(review), "secrets-denied").passed());
    }

    @Test
    @DisplayName("A tool-scoped rule cannot slip past: every scoped tool is checked")
    void toolScopedBypass() {
        List<PolicyInvariants.Result> results = seedWithFirstRule(
                allow("ci-deletes-prod", "{actions: [DELETE], tools: [ci-runner], resource: {contains: [\"prod\"]}}"));
        PolicyInvariants.Result prodDelete = result(results, "production-delete-not-allowed");
        assertFalse(prodDelete.passed());
        assertTrue(prodDelete.failures().stream().allMatch(f -> "ci-runner".equals(f.tool())));
        assertEquals(4, prodDelete.failures().size());
    }

    @Test
    @DisplayName("ALLOW on admin EXECUTE breaks admin-execute-not-allowed")
    void adminExecuteAllowed() {
        List<PolicyInvariants.Result> results = seedWithFirstRule(
                allow("run-admin", "{actions: [EXECUTE], resource: {glob: [\"**admin**\"]}}"));
        PolicyInvariants.Result admin = result(results, "admin-execute-not-allowed");
        assertFalse(admin.passed());
        assertEquals(List.of("admin/reset.sh", "scripts/admin-tools.sh"),
                admin.failures().stream().map(PolicyInvariants.Failure::resource).toList());
    }

    @Test
    @DisplayName("An ALLOW default breaks default-not-allow-for-destructive for DELETE and EXECUTE")
    void allowDefault() {
        String yaml = "rules:\n" + BundledPolicy.yaml().substring(BundledPolicy.yaml().indexOf("  - id:"),
                BundledPolicy.yaml().indexOf("default:")) + SAFE_DEFAULT.replace("DENY", "ALLOW");
        List<PolicyInvariants.Result> results = PolicyInvariants.check(PolicyParser.parse(yaml, 3));
        PolicyInvariants.Result fallback = result(results, "default-not-allow-for-destructive");
        assertFalse(fallback.passed());
        assertEquals(List.of(ActionType.DELETE, ActionType.EXECUTE),
                fallback.failures().stream().map(PolicyInvariants.Failure::action).toList());
        assertEquals("default", fallback.failures().get(0).ruleId());
    }

    @Test
    @DisplayName("A policy with no rules and a DENY default passes (deny everything is safe)")
    void denyEverything() {
        assertTrue(PolicyInvariants.allPassed(PolicyInvariants.check(PolicyParser.parse("rules: []\n" + SAFE_DEFAULT, 4))));
    }
}
