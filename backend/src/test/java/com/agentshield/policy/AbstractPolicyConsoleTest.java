package com.agentshield.policy;

import com.agentshield.auth.OperatorTestSupport;
import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import com.agentshield.security.AdminApiKeyAuthenticationFilter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.agentshield.auth.OperatorTestSupport.xsrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Two signed-in admins (Ada and Grace), a reviewer and a viewer, working on policies through the real sessions. */
abstract class AbstractPolicyConsoleTest {

    static final String DENY_DELETES = BundledPolicy.yaml().replace("rules:\n", """
            rules:
              - id: deny-all-deletes
                description: MARKER-IN-YAML nothing is deleted.
                match: {actions: [DELETE]}
                decision: DENY
                riskScore: 92
                resourceSensitivity: CRITICAL
                reason: Deletes are switched off.
            """);

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired PolicyService policyService;
    @Autowired PolicyEngine policyEngine;
    @Autowired OperatorRepository operatorRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Value("${agentshield.security.admin-api-key}") String adminApiKey;

    MockHttpSession ada;
    MockHttpSession grace;
    MockHttpSession reviewer;
    MockHttpSession viewer;
    UUID adaId;
    UUID graceId;

    @BeforeEach
    void signIn() throws Exception {
        PolicyDatabaseReset.reset(jdbc, policyService);
        operatorRepository.deleteAll();
        jdbc.update("DELETE FROM admin_audit_log");
        OperatorTestSupport support = new OperatorTestSupport(mockMvc, operatorRepository, passwordEncoder);
        adaId = support.create("ada@example.test", "Ada Admin", OperatorRole.ADMIN).getId();
        graceId = support.create("grace@example.test", "Grace Admin", OperatorRole.ADMIN).getId();
        support.create("rev@example.test", "Rev", OperatorRole.REVIEWER);
        support.create("view@example.test", "View", OperatorRole.VIEWER);
        ada = support.login("ada@example.test");
        grace = support.login("grace@example.test");
        reviewer = support.login("rev@example.test");
        viewer = support.login("view@example.test");
    }

    @AfterEach
    void resetPolicies() {
        PolicyDatabaseReset.reset(jdbc, policyService);
        operatorRepository.deleteAll();
    }

    /** As a signed-in operator, or with the admin key when {@code session} is null. */
    ResultActions as(MockHttpSession session, MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (session == null) {
            request.header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey);
        } else {
            request.session(session).with(xsrf());
        }
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }

    JsonNode json(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }

    JsonNode draft(MockHttpSession session, String yaml) throws Exception {
        return json(as(session, post("/api/v1/policies"), Map.of("yaml", yaml, "note", "n")).andExpect(status().isCreated()));
    }

    JsonNode version(MockHttpSession session, int version) throws Exception {
        return json(as(session, get("/api/v1/policies/" + version), null).andExpect(status().isOk()));
    }

    /** Edits the draft exactly as the console does: sending back what it loaded. */
    ResultActions edit(MockHttpSession session, JsonNode loaded, String yaml, String note) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("yaml", yaml, "note", note));
        body.put("expectedSha256", loaded.get("sha256").asText());
        body.put("expectedUpdatedAt", loaded.get("updatedAt"));
        return as(session, put("/api/v1/policies/" + loaded.get("version").asInt()), body);
    }

    ResultActions activate(MockHttpSession session, JsonNode reviewed, int activeVersion) throws Exception {
        return as(session, post("/api/v1/policies/" + reviewed.get("version").asInt() + "/activate"),
                Map.of("expectedSha256", reviewed.get("sha256").asText(), "expectedActiveVersion", activeVersion,
                        "activatedBy", "Mallory"));
    }

    ResultActions rollback(MockHttpSession session, int activeVersion, int targetVersion) throws Exception {
        return as(session, post("/api/v1/policies/rollback"), Map.of("expectedActiveVersion", activeVersion,
                "expectedTargetVersion", targetVersion, "activatedBy", "Mallory"));
    }

    List<Map<String, Object>> adminLog() {
        return jdbc.queryForList("SELECT actor, action, target, detail FROM admin_audit_log "
                + "WHERE action LIKE 'POLICY%' ORDER BY id");
    }
}
