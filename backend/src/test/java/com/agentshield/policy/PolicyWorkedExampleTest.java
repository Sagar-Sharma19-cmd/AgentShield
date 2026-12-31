package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Keeps the docs/policies.md worked example honest: the Terraform rule placed before review-execute. */
class PolicyWorkedExampleTest {

    private static final String RULE = """
              - id: review-terraform-infra
                description: Terraform runs against infra/ always need a human.
                match:
                  actions: [EXECUTE]
                  tools: [terraform]
                  resource:
                    startsWith: ["infra/"]
                decision: REVIEW
                riskScore: 40
                resourceSensitivity: SENSITIVE
                reason: Terraform execution on infrastructure requires review.
            """;

    @Test
    @DisplayName("Worked example: Terraform rule changes only Terraform EXECUTE on infra/, secrets stay DENY")
    void workedExample() {
        String yaml = BundledPolicy.yaml().replace("  - id: review-execute\n", RULE + "  - id: review-execute\n");
        CompiledPolicy draft = PolicyParser.parse(yaml, 2);
        CompiledPolicy active = BundledPolicy.load();

        PolicyEvaluationResult terraform = draft.evaluate(ActionType.EXECUTE, "terraform", "infra/main.tf");
        assertEquals("review-terraform-infra", terraform.getRuleId());
        assertEquals(40, terraform.getRiskScore());
        assertEquals("review-execute", active.evaluate(ActionType.EXECUTE, "terraform", "infra/main.tf").getRuleId());

        assertEquals("review-execute", draft.evaluate(ActionType.EXECUTE, "bash", "scripts/build.sh").getRuleId());
        PolicyEvaluationResult secret = draft.evaluate(ActionType.READ, "terraform", "infra/.env");
        assertEquals(DecisionType.DENY, secret.getDecision());
        assertEquals("deny-secret-resources", secret.getRuleId());
        assertEquals(DecisionType.DENY, draft.evaluate(ActionType.EXECUTE, "terraform", "infra/.env").getDecision());

        assertTrue(PolicyInvariants.allPassed(PolicyInvariants.check(draft)));
    }

    @Test
    @DisplayName("Worked example caveat: placed first, the rule overrides the secret DENY and the samples miss it")
    void placedFirstIsNotCaught() {
        String yaml = BundledPolicy.yaml().replace("rules:\n", "rules:\n" + RULE);
        CompiledPolicy draft = PolicyParser.parse(yaml, 2);
        assertEquals(DecisionType.REVIEW, draft.evaluate(ActionType.EXECUTE, "terraform", "infra/.env").getDecision());
        assertTrue(PolicyInvariants.allPassed(PolicyInvariants.check(draft)));
    }
}
