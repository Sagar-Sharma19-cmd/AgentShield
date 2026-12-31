package com.agentshield.policy;

import com.agentshield.audit.AuditRepository;
import com.agentshield.review.ReviewRequestRepository;
import com.agentshield.security.AdminApiKeyAuthenticationFilter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** P1 policy admin API: auth, drafts, validation (422 with lines), dry-run tests, activation, rollback. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PolicyControllerIntegrationTest {

    static final String AWS_KEY = "AKIA" + "IOSFODNN7EXAMPLE";

    /** The seed plus one tool-scoped rule first: terraform EXECUTE on infra/ is REVIEW at 40. Passes invariants. */
    static final String TERRAFORM_POLICY = BundledPolicy.yaml().replace("rules:\n", """
            rules:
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
            """);

    /** Breaks secrets-denied: allows reading .env files. */
    static final String UNSAFE_POLICY = BundledPolicy.yaml().replace("rules:\n", """
            rules:
              - id: read-env
                description: unsafe
                match: {actions: [READ], resource: {endsWith: [".env"]}}
                decision: ALLOW
                riskScore: 5
                resourceSensitivity: INTERNAL
                reason: ok
            """);

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PolicyService policyService;
    @Autowired
    private PolicyEngine policyEngine;
    @Autowired
    private AuditRepository auditRepository;
    @Autowired
    private ReviewRequestRepository reviewRequestRepository;

    @Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;

    @BeforeEach
    @AfterEach
    void resetPolicies() {
        PolicyDatabaseReset.reset(jdbc, policyService);
    }

    private ResultActions admin(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }

    private int createDraft(String yaml) throws Exception {
        JsonNode body = objectMapper.readTree(admin(post("/api/v1/policies"), Map.of("yaml", yaml, "note", "test"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        return body.get("version").asInt();
    }

    // ------------------------------------------------------------------ auth

    @Test
    @DisplayName("Every policy endpoint needs the admin key: 401 without it or with a wrong one")
    void requiresAdminKey() throws Exception {
        mockMvc.perform(get("/api/v1/policies")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/policies/active")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/policies/1")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/policies").contentType(MediaType.APPLICATION_JSON).content("{\"yaml\":\"x\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/policies/1/activate").contentType(MediaType.APPLICATION_JSON)
                .content("{\"activatedBy\":\"x\"}")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/policies/rollback").header(AdminApiKeyAuthenticationFilter.HEADER, "wrong-key")
                .contentType(MediaType.APPLICATION_JSON).content("{\"activatedBy\":\"x\"}")).andExpect(status().isUnauthorized());
        assertEquals(1, policyEngine.activePolicy().version());
    }

    // ------------------------------------------------------------------ reads

    @Test
    @DisplayName("Seed: version 1 ACTIVE and in force; list has no YAML, single GET and /active have it")
    void readsSeed() throws Exception {
        admin(get("/api/v1/policies"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].version").value(1))
                .andExpect(jsonPath("$[0].status").value("ACTIVE"))
                .andExpect(jsonPath("$[0].inForce").value(true))
                .andExpect(jsonPath("$[0].yaml").doesNotExist());
        admin(get("/api/v1/policies/1"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$.yaml").value(BundledPolicy.yaml()))
                .andExpect(jsonPath("$.sha256").value(PolicyParser.sha256(BundledPolicy.yaml())));
        admin(get("/api/v1/policies/active"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.createdBy").value("system"));
        admin(get("/api/v1/policies/42"), null).andExpect(status().isNotFound());
        admin(get("/api/v1/policies/abc"), null).andExpect(status().isBadRequest());
    }

    // ------------------------------------------------------------------ drafts

    @Test
    @DisplayName("Create DRAFT; invalid YAML is 422 with line numbers and stores nothing; input sizes are validated")
    void createDraft() throws Exception {
        admin(post("/api/v1/policies"), Map.of("yaml", TERRAFORM_POLICY, "note", "terraform", "createdBy", "sagar"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.createdBy").value("sagar"))
                .andExpect(jsonPath("$.inForce").value(false));

        admin(post("/api/v1/policies"), Map.of("yaml", "rules:\n  - id: Bad_Id\n    decision: MAYBE\n"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errors[0].line").value(1))
                .andExpect(jsonPath("$.errors[0].message").value(containsString("'default'")))
                .andExpect(jsonPath("$.errors[1].line").value(2));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM policy_versions", Integer.class));

        admin(post("/api/v1/policies"), Map.of("yaml", "x".repeat(PolicyParser.MAX_CODE_POINTS + 1)))
                .andExpect(status().isBadRequest());
        admin(post("/api/v1/policies"), Map.of("yaml", TERRAFORM_POLICY, "note", "n".repeat(501)))
                .andExpect(status().isBadRequest());
        admin(post("/api/v1/policies"), Map.of("note", "no yaml")).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("A DRAFT can be edited (PUT); ACTIVE and ARCHIVED versions are immutable (409)")
    void editDraft() throws Exception {
        int draft = createDraft(BundledPolicy.yaml());
        admin(put("/api/v1/policies/" + draft), Map.of("yaml", TERRAFORM_POLICY, "note", "edited"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value("edited"))
                .andExpect(jsonPath("$.sha256").value(PolicyParser.sha256(TERRAFORM_POLICY)));
        admin(put("/api/v1/policies/" + draft), Map.of("yaml", "rules: [")).andExpect(status().isUnprocessableEntity());
        admin(put("/api/v1/policies/1"), Map.of("yaml", TERRAFORM_POLICY)).andExpect(status().isConflict());

        admin(post("/api/v1/policies/" + draft + "/activate"), Map.of("activatedBy", "ops")).andExpect(status().isOk());
        admin(put("/api/v1/policies/1"), Map.of("yaml", TERRAFORM_POLICY))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("ARCHIVED")));
        admin(put("/api/v1/policies/" + draft), Map.of("yaml", BundledPolicy.yaml())).andExpect(status().isConflict());
        admin(put("/api/v1/policies/77"), Map.of("yaml", BundledPolicy.yaml())).andExpect(status().isNotFound());
    }

    // ------------------------------------------------------------------ dry run

    @Test
    @DisplayName("Test is a dry run: per-sample decision, rule, comparison with ACTIVE, invariants; writes nothing")
    void testDryRun() throws Exception {
        int draft = createDraft(TERRAFORM_POLICY);
        long auditRows = auditRepository.count();
        long reviews = reviewRequestRepository.count();

        String body = admin(post("/api/v1/policies/" + draft + "/test"), List.of(
                Map.of("action", "EXECUTE", "tool", "terraform", "resource", "infra/main.tf"),
                Map.of("action", "READ", "tool", "filesystem", "resource", "src/App.java"),
                Map.of("action", "WRITE", "tool", "filesystem", "resource", "out/report.txt",
                        "arguments", Map.of("token", AWS_KEY))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(draft))
                .andExpect(jsonPath("$.activeVersion").value(1))
                .andExpect(jsonPath("$.invariantsPassed").value(true))
                .andExpect(jsonPath("$.invariants", hasSize(4)))
                .andExpect(jsonPath("$.results[0].index").value(0))
                .andExpect(jsonPath("$.results[0].decision").value("REVIEW"))
                .andExpect(jsonPath("$.results[0].ruleId").value("review-terraform-infra"))
                .andExpect(jsonPath("$.results[0].riskScore").value(40))
                .andExpect(jsonPath("$.results[0].activeRuleId").value("review-execute"))
                .andExpect(jsonPath("$.results[0].activeRiskScore").value(60))
                .andExpect(jsonPath("$.results[0].comparison").value("CHANGED"))
                .andExpect(jsonPath("$.results[0].resource").doesNotExist())
                .andExpect(jsonPath("$.results[1].ruleId").value("allow-read"))
                .andExpect(jsonPath("$.results[1].comparison").value("SAME"))
                .andExpect(jsonPath("$.results[1].inspectionVerdict").value("CLEAN"))
                .andExpect(jsonPath("$.results[2].decision").value("ALLOW"))
                .andExpect(jsonPath("$.results[2].inspectionVerdict").value("DENY"))
                .andExpect(jsonPath("$.results[2].inspectionFindings[0].type").value("AWS_ACCESS_KEY"))
                .andExpect(content().string(not(containsString(AWS_KEY))))
                .andReturn().getResponse().getContentAsString();

        assertEquals(auditRows, auditRepository.count());
        assertEquals(reviews, reviewRequestRepository.count());
        assertEquals(1, policyEngine.activePolicy().version());
        assertEquals(false, objectMapper.readTree(body).has("decisionToken"));
    }

    @Test
    @DisplayName("Test reports invariant failures; sample count and sample fields are validated")
    void testValidation() throws Exception {
        int unsafe = createDraft(UNSAFE_POLICY);
        admin(post("/api/v1/policies/" + unsafe + "/test"),
                List.of(Map.of("action", "READ", "tool", "filesystem", "resource", ".env")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results[0].decision").value("ALLOW"))
                .andExpect(jsonPath("$.results[0].activeDecision").value("DENY"))
                .andExpect(jsonPath("$.invariantsPassed").value(false))
                .andExpect(jsonPath("$.invariants[0].id").value("secrets-denied"))
                .andExpect(jsonPath("$.invariants[0].passed").value(false));

        List<Map<String, String>> tooMany = new ArrayList<>();
        for (int i = 0; i <= PolicyService.MAX_TEST_SAMPLES; i++) {
            tooMany.add(Map.of("action", "READ", "tool", "t", "resource", "r"));
        }
        admin(post("/api/v1/policies/1/test"), tooMany).andExpect(status().isBadRequest());
        admin(post("/api/v1/policies/1/test"), List.of()).andExpect(status().isBadRequest());
        Map<String, String> noTool = new HashMap<>(Map.of("action", "READ", "resource", "r"));
        admin(post("/api/v1/policies/1/test"), List.of(noTool)).andExpect(status().isBadRequest());
        admin(post("/api/v1/policies/1/test"), List.of(Map.of("action", "COPY", "tool", "t", "resource", "r")))
                .andExpect(status().isBadRequest());
        admin(post("/api/v1/policies/99/test"), List.of(Map.of("action", "READ", "tool", "t", "resource", "r")))
                .andExpect(status().isNotFound());
    }

    // ------------------------------------------------------------------ activation and rollback

    @Test
    @DisplayName("Activation swaps the engine without restart, archives the old version and records the activation")
    void activate() throws Exception {
        int draft = createDraft(TERRAFORM_POLICY);
        admin(post("/api/v1/policies/" + draft + "/activate"), Map.of("activatedBy", "ops-oncall"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(draft))
                .andExpect(jsonPath("$.previousVersion").value(1))
                .andExpect(jsonPath("$.kind").value("ACTIVATE"))
                .andExpect(jsonPath("$.activatedBy").value("ops-oncall"))
                .andExpect(jsonPath("$.invariants", hasSize(4)));

        assertEquals(draft, policyEngine.activePolicy().version());
        assertEquals("review-terraform-infra", policyEngine.activePolicy()
                .evaluate(com.agentshield.model.ActionType.EXECUTE, "terraform", "infra/x").getRuleId());
        admin(get("/api/v1/policies/active"), null).andExpect(jsonPath("$.version").value(draft));
        admin(get("/api/v1/policies/1"), null).andExpect(jsonPath("$.status").value("ARCHIVED"))
                .andExpect(jsonPath("$.inForce").value(false));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM policy_versions WHERE status = 'ACTIVE'", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM policy_activations WHERE from_version = 1 AND to_version = ? "
                + "AND kind = 'ACTIVATE' AND activated_by = 'ops-oncall'", Integer.class, draft));

        admin(post("/api/v1/policies/" + draft + "/activate"), Map.of("activatedBy", "ops")).andExpect(status().isConflict());
        admin(post("/api/v1/policies/" + draft + "/activate"), Map.of()).andExpect(status().isBadRequest());
        admin(post("/api/v1/policies/99/activate"), Map.of("activatedBy", "ops")).andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("Activation is refused (422) when an invariant fails, listing the failing cases; nothing changes")
    void activationRefusedByInvariant() throws Exception {
        int unsafe = createDraft(UNSAFE_POLICY);
        admin(post("/api/v1/policies/" + unsafe + "/activate"), Map.of("activatedBy", "ops"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.invariants[0].id").value("secrets-denied"))
                .andExpect(jsonPath("$.invariants[0].passed").value(false))
                .andExpect(jsonPath("$.invariants[0].failures[0].action").value("READ"))
                .andExpect(jsonPath("$.invariants[0].failures[0].resource").value(".env"))
                .andExpect(jsonPath("$.invariants[0].failures[0].decision").value("ALLOW"))
                .andExpect(jsonPath("$.invariants[0].failures[0].ruleId").value("read-env"));

        assertEquals(1, policyEngine.activePolicy().version());
        admin(get("/api/v1/policies/" + unsafe), null).andExpect(jsonPath("$.status").value("DRAFT"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM policy_activations", Integer.class));
    }

    @Test
    @DisplayName("Rollback re-activates the previous version (twice returns to the start); 409 with no previous version")
    void rollback() throws Exception {
        admin(post("/api/v1/policies/rollback"), Map.of("activatedBy", "ops"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("no previous version")));

        int draft = createDraft(TERRAFORM_POLICY);
        admin(post("/api/v1/policies/" + draft + "/activate"), Map.of("activatedBy", "ops")).andExpect(status().isOk());

        admin(post("/api/v1/policies/rollback"), Map.of("activatedBy", "ops"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.previousVersion").value(draft))
                .andExpect(jsonPath("$.kind").value("ROLLBACK"));
        assertEquals(1, policyEngine.activePolicy().version());
        admin(get("/api/v1/policies/" + draft), null).andExpect(jsonPath("$.status").value("ARCHIVED"));

        admin(post("/api/v1/policies/rollback"), Map.of("activatedBy", "ops"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(draft));
        assertEquals(draft, policyEngine.activePolicy().version());
        assertEquals(4, jdbc.queryForObject("SELECT COUNT(*) FROM policy_activations", Integer.class));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM policy_activations WHERE kind = 'ROLLBACK'", Integer.class));
    }

    @Test
    @DisplayName("An ARCHIVED version can be re-activated explicitly")
    void reactivateArchived() throws Exception {
        int draft = createDraft(TERRAFORM_POLICY);
        admin(post("/api/v1/policies/" + draft + "/activate"), Map.of("activatedBy", "ops")).andExpect(status().isOk());
        admin(post("/api/v1/policies/1/activate"), Map.of("activatedBy", "ops"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.previousVersion").value(draft));
        assertEquals(1, policyEngine.activePolicy().version());
    }
}
