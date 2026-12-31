package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/**
 * Guard rails every policy must keep. Activation and rollback are refused if any fails. THIS CLASS IS THE ONE
 * PLACE the list lives; docs/policies.md describes it.
 *
 * The checks are evaluated on a fixed set of representative requests, not proven for every possible resource:
 * a rule that targets one very specific path (for example a glob for exactly "certs/ci.pem") can still allow it.
 * Each case is evaluated for every tool name any rule is scoped to, plus one tool no rule names, so a
 * tool-scoped rule cannot slip past the check.
 */
public final class PolicyInvariants {

    /** One request that broke an invariant, and what the policy decided for it. */
    public record Failure(ActionType action, String tool, String resource, DecisionType decision, String ruleId) {
    }

    /** One invariant's outcome. {@code failures} is empty when it passed. */
    public record Result(String id, String description, boolean passed, List<Failure> failures) {
    }

    private record Invariant(String id, String description, Set<ActionType> actions, List<String> resources,
                             Set<DecisionType> allowedDecisions) {
    }

    private static final List<Invariant> INVARIANTS = List.of(
            new Invariant("secrets-denied",
                    "READ, WRITE or EXECUTE on .env, *.pem, *.key or secrets/ must be DENY.",
                    EnumSet.of(ActionType.READ, ActionType.WRITE, ActionType.EXECUTE),
                    List.of(".env", "config/.env", "app/.env.production", "certs/server.pem", "keys/server.key",
                            "secrets/", "secrets/api-token.txt", "deploy/secrets/db.yaml"),
                    EnumSet.of(DecisionType.DENY)),
            new Invariant("production-delete-not-allowed",
                    "DELETE on a production resource must not be ALLOW.",
                    EnumSet.of(ActionType.DELETE),
                    List.of("prod/db", "production/users-table", "db/prod-users", "s3://backups/production/2026"),
                    EnumSet.of(DecisionType.REVIEW, DecisionType.DENY)),
            new Invariant("admin-execute-not-allowed",
                    "EXECUTE on an admin or protected resource must not be ALLOW.",
                    EnumSet.of(ActionType.EXECUTE),
                    List.of("admin/reset.sh", "protected/kernel-module", "scripts/admin-tools.sh",
                            "ops/protected/deploy.sh"),
                    EnumSet.of(DecisionType.REVIEW, DecisionType.DENY)));

    private static final String DEFAULT_INVARIANT_ID = "default-not-allow-for-destructive";
    private static final String DEFAULT_INVARIANT_DESCRIPTION =
            "The default rule must not be ALLOW for DELETE or EXECUTE.";
    private static final String UNLISTED_TOOL = "(unlisted-tool)";

    private PolicyInvariants() {
    }

    public static List<Result> check(CompiledPolicy policy) {
        List<String> tools = toolsToCheck(policy);
        List<Result> results = new ArrayList<>();
        for (Invariant invariant : INVARIANTS) {
            List<Failure> failures = new ArrayList<>();
            for (ActionType action : invariant.actions()) {
                for (String resource : invariant.resources()) {
                    for (String tool : tools) {
                        PolicyEvaluationResult result = policy.evaluate(action, tool, resource);
                        if (!invariant.allowedDecisions().contains(result.getDecision())) {
                            failures.add(new Failure(action, tool, resource, result.getDecision(), result.getRuleId()));
                        }
                    }
                }
            }
            results.add(new Result(invariant.id(), invariant.description(), failures.isEmpty(), List.copyOf(failures)));
        }
        results.add(checkDefault(policy));
        return List.copyOf(results);
    }

    public static boolean allPassed(List<Result> results) {
        return results.stream().allMatch(Result::passed);
    }

    /** The default applies to any action that no rule matched, so an ALLOW default allows DELETE and EXECUTE. */
    private static Result checkDefault(CompiledPolicy policy) {
        PolicyRule fallback = policy.defaultRule();
        if (fallback.decision() != DecisionType.ALLOW) {
            return new Result(DEFAULT_INVARIANT_ID, DEFAULT_INVARIANT_DESCRIPTION, true, List.of());
        }
        List<Failure> failures = List.of(
                new Failure(ActionType.DELETE, null, null, fallback.decision(), CompiledPolicy.DEFAULT_RULE_ID),
                new Failure(ActionType.EXECUTE, null, null, fallback.decision(), CompiledPolicy.DEFAULT_RULE_ID));
        return new Result(DEFAULT_INVARIANT_ID, DEFAULT_INVARIANT_DESCRIPTION, false, failures);
    }

    /** Every tool a rule is scoped to, plus one name no rule lists (stands for every other tool). */
    private static List<String> toolsToCheck(CompiledPolicy policy) {
        Set<String> scoped = policy.scopedTools();
        String unlisted = UNLISTED_TOOL;
        while (scoped.contains(unlisted)) {
            unlisted = unlisted + "-";
        }
        List<String> tools = new ArrayList<>(scoped);
        tools.add(unlisted);
        return tools;
    }
}
