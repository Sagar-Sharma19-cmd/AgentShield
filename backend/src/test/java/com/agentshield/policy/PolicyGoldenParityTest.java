package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvFileSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Golden parity table for the seeded policy (P1). Every row was produced by the original Java if-statement
 * PolicyEngine, which was run side by side with the YAML engine over the same table (288 cases including null
 * action and null resource, all identical) before the Java rules were removed. Any change to
 * default-policy.yaml that changes an outcome fails here.
 */
class PolicyGoldenParityTest {

    private static final CompiledPolicy POLICY = BundledPolicy.load();

    @ParameterizedTest(name = "{0} {1} -> {2} {3}")
    @CsvFileSource(resources = "/policies/golden-parity.csv", numLinesToSkip = 1)
    @DisplayName("Seeded YAML policy gives the original Java rules' decision, score, sensitivity and reason")
    void matchesOriginalJavaRules(ActionType action, String resource, DecisionType decision, int riskScore,
                                  ResourceSensitivity sensitivity, String reason) {
        PolicyEvaluationResult result = POLICY.evaluate(action, "any-tool", resource);

        assertEquals(decision, result.getDecision());
        assertEquals(riskScore, result.getRiskScore());
        assertEquals(sensitivity, result.getResourceSensitivity());
        assertEquals(reason, result.getReason());
    }

    @Test
    @DisplayName("Null resource is treated as empty, and a null action falls through to the secret rule or the default")
    void nullActionAndResource() {
        PolicyEvaluationResult nullResource = POLICY.evaluate(ActionType.READ, "t", null);
        assertEquals(DecisionType.ALLOW, nullResource.getDecision());
        assertEquals(10, nullResource.getRiskScore());
        assertEquals(ResourceSensitivity.INTERNAL, nullResource.getResourceSensitivity());

        PolicyEvaluationResult nullAction = POLICY.evaluate(null, "t", "src/App.java");
        assertEquals(DecisionType.DENY, nullAction.getDecision());
        assertEquals(85, nullAction.getRiskScore());
        assertEquals(ResourceSensitivity.SENSITIVE, nullAction.getResourceSensitivity());
        assertEquals("Action not explicitly permitted by security policy.", nullAction.getReason());
        assertEquals(CompiledPolicy.DEFAULT_RULE_ID, nullAction.getRuleId());

        PolicyEvaluationResult nullActionSecret = POLICY.evaluate(null, "t", ".env");
        assertEquals(DecisionType.DENY, nullActionSecret.getDecision());
        assertEquals(90, nullActionSecret.getRiskScore());
    }

    @Test
    @DisplayName("The tool name does not change any seeded decision (no seeded rule is tool-scoped)")
    void toolDoesNotMatter() {
        for (String tool : new String[] {"filesystem", "bash", "http-client", ""}) {
            assertEquals(DecisionType.REVIEW, POLICY.evaluate(ActionType.DELETE, tool, "dev/tmp").getDecision());
            assertEquals("review-delete", POLICY.evaluate(ActionType.DELETE, tool, "dev/tmp").getRuleId());
        }
    }
}
