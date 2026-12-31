package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** P1: the policy YAML format, its validation errors (with line numbers) and YAML safety limits. */
class PolicyParserTest {

    private static final String DEFAULT_BLOCK = """
            default:
              decision: DENY
              riskScore: 85
              resourceSensitivity: SENSITIVE
              reason: Not permitted.
            """;

    private static String rule(String id, String match, String decision) {
        return """
                  - id: %s
                    description: test rule
                    match: %s
                    decision: %s
                    riskScore: 10
                    resourceSensitivity: INTERNAL
                    reason: Because.
                """.formatted(id, match, decision);
    }

    private static List<PolicyValidationError> errorsOf(String yaml) {
        return assertThrows(PolicyValidationException.class, () -> PolicyParser.parse(yaml, 2)).errors();
    }

    private static PolicyValidationError only(String yaml) {
        List<PolicyValidationError> errors = errorsOf(yaml);
        assertEquals(1, errors.size(), errors.toString());
        return errors.get(0);
    }

    // ------------------------------------------------------------------ valid documents

    @Test
    @DisplayName("Bundled default policy parses: 11 rules, DENY default, version label and sha256 set")
    void bundledPolicyParses() {
        CompiledPolicy policy = PolicyParser.parse(BundledPolicy.yaml(), 1);
        assertEquals(11, policy.rules().size());
        assertEquals(DecisionType.DENY, policy.defaultRule().decision());
        assertEquals(1, policy.version());
        assertEquals(PolicyParser.sha256(BundledPolicy.yaml()), policy.sha256());
        assertEquals(64, policy.sha256().length());
    }

    @Test
    @DisplayName("First match wins, tools are exact, resource patterns are case-insensitive, unmatched gets 'default'")
    void matchingSemantics() {
        String yaml = "rules:\n"
                + rule("terraform-apply", "{actions: [EXECUTE], tools: [terraform], resource: {startsWith: [\"Infra/\"]}}", "REVIEW")
                + rule("any-execute", "{actions: [EXECUTE]}", "DENY")
                + rule("glob-docs", "{resource: {glob: [\"docs/**/*.md\"]}}", "ALLOW")
                + DEFAULT_BLOCK;
        CompiledPolicy policy = PolicyParser.parse(yaml, 7);

        assertEquals("terraform-apply", policy.evaluate(ActionType.EXECUTE, "terraform", "INFRA/main.tf").getRuleId());
        assertEquals("any-execute", policy.evaluate(ActionType.EXECUTE, "Terraform", "infra/main.tf").getRuleId());
        assertEquals("glob-docs", policy.evaluate(ActionType.READ, "x", "docs/a/b/Guide.MD").getRuleId());
        assertEquals("default", policy.evaluate(ActionType.READ, "x", "docs-guide.md").getRuleId());
        assertEquals(7, policy.evaluate(ActionType.READ, "x", "y").getPolicyVersion());
    }

    @Test
    @DisplayName("An empty rule list is valid: everything gets the default")
    void emptyRules() {
        CompiledPolicy policy = PolicyParser.parse("rules: []\n" + DEFAULT_BLOCK, 2);
        assertEquals("default", policy.evaluate(ActionType.READ, "t", "r").getRuleId());
    }

    // ------------------------------------------------------------------ validation errors with line numbers

    @Test
    @DisplayName("Unknown top-level key and unknown rule key are errors on their own line")
    void unknownKeys() {
        List<PolicyValidationError> errors = errorsOf("""
                rules:
                  - id: a
                    description: d
                    match: {}
                    decision: ALLOW
                    riskScore: 1
                    resourceSensitivity: PUBLIC
                    reason: r
                    priority: 5
                extra: true
                """ + DEFAULT_BLOCK);
        assertEquals(2, errors.size(), errors.toString());
        assertEquals(9, errors.get(0).line());
        assertTrue(errors.get(0).message().contains("Unknown key 'priority'"));
        assertEquals(10, errors.get(1).line());
        assertTrue(errors.get(1).message().contains("Unknown key 'extra'"));
    }

    @Test
    @DisplayName("Unknown key inside match and inside match.resource")
    void unknownMatchKeys() {
        List<PolicyValidationError> errors = errorsOf("rules:\n"
                + rule("a", "{agent: [x]}", "ALLOW")
                + rule("b", "{resource: {regex: [\".*\"]}}", "ALLOW")
                + DEFAULT_BLOCK);
        assertEquals(2, errors.size(), errors.toString());
        assertEquals(4, errors.get(0).line());
        assertTrue(errors.get(0).message().contains("Unknown key 'agent'"));
        assertEquals(11, errors.get(1).line());
        assertTrue(errors.get(1).message().contains("Unknown key 'regex'"));
    }

    @Test
    @DisplayName("Duplicate rule ids name the first line")
    void duplicateIds() {
        PolicyValidationError error = only("rules:\n" + rule("same", "{}", "ALLOW") + rule("same", "{}", "DENY")
                + DEFAULT_BLOCK);
        assertEquals(9, error.line());
        assertEquals("Duplicate rule id 'same' (first used on line 2).", error.message());
    }

    @Test
    @DisplayName("Duplicate keys in one mapping are refused")
    void duplicateKeys() {
        PolicyValidationError error = only("""
                rules: []
                default:
                  decision: DENY
                  decision: ALLOW
                  riskScore: 85
                  resourceSensitivity: SENSITIVE
                  reason: r
                """);
        assertEquals(4, error.line());
        assertTrue(error.message().startsWith("Duplicate key 'decision'"), error.message());
    }

    @Test
    @DisplayName("Missing default and missing rules are errors")
    void missingDefaultAndRules() {
        PolicyValidationError noDefault = only("rules: []\n");
        assertEquals(1, noDefault.line());
        assertTrue(noDefault.message().contains("Missing required key 'default'"));

        PolicyValidationError noRules = only(DEFAULT_BLOCK);
        assertTrue(noRules.message().contains("Missing required key 'rules'"));
    }

    @Test
    @DisplayName("Invalid enums (decision, action, sensitivity) list the allowed values")
    void invalidEnums() {
        List<PolicyValidationError> errors = errorsOf("rules:\n"
                + rule("a", "{actions: [READ, COPY]}", "ALOW")
                + DEFAULT_BLOCK.replace("SENSITIVE", "SECRET"));
        assertEquals(3, errors.size(), errors.toString());
        assertEquals("Invalid action 'COPY'. Allowed: READ, WRITE, DELETE, EXECUTE, EXTERNAL_REQUEST.", errors.get(0).message());
        assertEquals(4, errors.get(0).line());
        assertEquals("Invalid decision 'ALOW'. Allowed: ALLOW, REVIEW, DENY.", errors.get(1).message());
        assertEquals(5, errors.get(1).line());
        assertTrue(errors.get(2).message().startsWith("Invalid resourceSensitivity 'SECRET'"));
        assertEquals(12, errors.get(2).line());
    }

    @Test
    @DisplayName("riskScore must be an integer from 0 to 100")
    void invalidScores() {
        assertEquals("'riskScore' must be from 0 to 100, not 101.",
                only("rules: []\n" + DEFAULT_BLOCK.replace("85", "101")).message());
        assertEquals("'riskScore' must be from 0 to 100, not -1.",
                only("rules: []\n" + DEFAULT_BLOCK.replace("85", "-1")).message());
        assertEquals("'riskScore' must be a whole number from 0 to 100.",
                only("rules: []\n" + DEFAULT_BLOCK.replace("85", "\"85\"")).message());
        assertEquals("'riskScore' must be a whole number from 0 to 100.",
                only("rules: []\n" + DEFAULT_BLOCK.replace("85", "8.5")).message());
    }

    @Test
    @DisplayName("Rule ids must be kebab-case; 'default' is reserved; required keys are listed")
    void idsAndRequiredKeys() {
        assertTrue(only("rules:\n" + rule("Deny_Prod", "{}", "DENY") + DEFAULT_BLOCK).message().contains("kebab-case"));
        assertEquals("Rule id 'default' is reserved for the default decision.",
                only("rules:\n" + rule("default", "{}", "DENY") + DEFAULT_BLOCK).message());
        PolicyValidationError missing = only("rules:\n  - id: a\n    match: {}\n" + DEFAULT_BLOCK);
        assertEquals(2, missing.line());
        assertEquals("A rule is missing required key(s): description, decision, riskScore, resourceSensitivity, reason.",
                missing.message());
    }

    @Test
    @DisplayName("Empty lists and an empty resource block are errors (omit the key to match anything)")
    void emptyLists() {
        assertTrue(only("rules:\n" + rule("a", "{actions: []}", "ALLOW") + DEFAULT_BLOCK).message()
                .contains("'actions' must not be empty"));
        assertTrue(only("rules:\n" + rule("a", "{resource: {}}", "ALLOW") + DEFAULT_BLOCK).message()
                .contains("needs at least one of"));
        assertTrue(only("rules:\n" + rule("a", "{resource: {contains: \"prod\"}}", "ALLOW") + DEFAULT_BLOCK).message()
                .contains("'contains' must be a list"));
    }

    @Test
    @DisplayName("YAML syntax errors report the line")
    void syntaxError() {
        PolicyValidationError error = only("rules: [\n  - id: a\n" + DEFAULT_BLOCK);
        assertTrue(error.message().startsWith("YAML syntax error"), error.message());
        assertTrue(error.line() != null && error.line() > 1);
    }

    @Test
    @DisplayName("Empty and non-mapping documents are refused")
    void emptyDocuments() {
        assertEquals(1, only("").line());
        assertEquals(1, only("# only a comment\n").line());
        assertTrue(only("- a\n- b\n").message().contains("must be a mapping"));
    }

    // ------------------------------------------------------------------ YAML safety

    @Test
    @DisplayName("Alias bomb (billion laughs) is refused by the alias limit")
    void aliasBomb() {
        String bomb = """
                a: &a ["x","x","x","x","x","x","x","x","x"]
                b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]
                c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]
                d: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]
                e: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]
                rules: []
                """ + DEFAULT_BLOCK;
        PolicyValidationError error = only(bomb);
        assertTrue(error.message().toLowerCase().contains("alias"), error.message());
    }

    @Test
    @DisplayName("Custom local tags, global (class) tags and non-core tags are refused")
    void customTags() {
        PolicyValidationError local = only("rules: []\n" + DEFAULT_BLOCK.replace("reason: Not permitted.",
                "reason: !custom Not permitted."));
        assertTrue(local.message().contains("not allowed"), local.message());
        assertEquals(6, local.line());

        PolicyValidationError global = only("rules: !!javax.script.ScriptEngineManager [x]\n" + DEFAULT_BLOCK);
        assertTrue(global.message().contains("not allowed") || global.message().contains("Global tag"), global.message());

        PolicyValidationError binary = only("rules: []\n" + DEFAULT_BLOCK.replace("reason: Not permitted.",
                "reason: !!binary aGVsbG8="));
        assertTrue(binary.message().contains("not allowed"), binary.message());
    }

    @Test
    @DisplayName("Documents over 64 KB are refused without a line number")
    void oversized() {
        String big = "rules: []\n" + DEFAULT_BLOCK + "# " + "x".repeat(PolicyParser.MAX_CODE_POINTS) + "\n";
        PolicyValidationError error = only(big);
        assertNull(error.line());
        assertTrue(error.message().contains("larger than 65536"));
    }

    @Test
    @DisplayName("More than 200 rules are refused")
    void tooManyRules() {
        StringBuilder yaml = new StringBuilder("rules:\n");
        for (int i = 0; i <= PolicyParser.MAX_RULES; i++) {
            yaml.append(rule("r-" + i, "{}", "DENY"));
        }
        PolicyValidationError error = only(yaml + DEFAULT_BLOCK);
        assertEquals(2, error.line());
        assertTrue(error.message().contains("at most 200 rules"));
    }

    @Test
    @DisplayName("Total resource-pattern size is capped, bounding the cost of one evaluation")
    void patternBudget() {
        StringBuilder yaml = new StringBuilder("rules:\n");
        String pattern = "\"" + "a".repeat(250) + "\"";
        for (int i = 0; i < 40; i++) {
            yaml.append(rule("r-" + i, "{resource: {glob: [" + pattern + "]}}", "DENY"));
        }
        PolicyValidationError error = only(yaml + DEFAULT_BLOCK);
        assertEquals(2, error.line());
        assertTrue(error.message().contains("limit is " + PolicyParser.MAX_TOTAL_PATTERN_CHARS), error.message());
    }

    @Test
    @DisplayName("Deeply nested documents are refused")
    void tooDeep() {
        String deep = "rules: []\n" + DEFAULT_BLOCK + "x: " + "[".repeat(30) + "]".repeat(30) + "\n";
        assertFalse(errorsOf(deep).isEmpty());
    }
}
