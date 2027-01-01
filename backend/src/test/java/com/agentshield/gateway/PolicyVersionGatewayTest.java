package com.agentshield.gateway;

import com.agentshield.audit.AuditLog;
import com.agentshield.auth.OperatorTestSupport;
import com.agentshield.model.DecisionType;
import com.agentshield.model.RiskTier;
import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import com.agentshield.policy.BundledPolicy;
import com.agentshield.policy.PolicyDatabaseReset;
import com.agentshield.policy.PolicyService;
import com.agentshield.riskengine.RiskAssessment;
import com.agentshield.security.AdminApiKeyAuthenticationFilter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.agentshield.auth.OperatorTestSupport.xsrf;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P1 in the gateway: every evaluation the policy decided records the policy version and rule id on its audit row
 * (also through the Audit API), escalations keep them, non-policy denials leave them NULL, and an activation takes
 * effect on the next request without a restart.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PolicyVersionGatewayTest extends AbstractTrajectoryGatewayTest {

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PolicyService policyService;

    @Autowired
    private OperatorRepository operatorRepository;
    @Autowired
    private PasswordEncoder passwordEncoder;

    @Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;

    @AfterEach
    void resetPolicies() {
        PolicyDatabaseReset.reset(jdbc, policyService);
    }

    private AuditLog audit(String session, String tool, String action, String resource) throws Exception {
        return auditFor(requestIdOf(send(session, tool, action, resource)));
    }

    @Test
    @DisplayName("Seeded policy: ALLOW, REVIEW and DENY rows record version 1 and the deciding rule")
    void seededRulesAreRecorded() throws Exception {
        String session = "p1-" + UUID.randomUUID();
        AuditLog read = audit(session, "filesystem", "READ", "src/Main.java");
        assertEquals(DecisionType.ALLOW, read.getDecision());
        assertEquals(1, read.getPolicyVersion());
        assertEquals("allow-read", read.getPolicyRuleId());

        AuditLog docs = audit(session, "docs", "READ", "docs/guide.md");
        assertEquals("allow-public-read", docs.getPolicyRuleId());

        AuditLog delete = audit(session, "filesystem", "DELETE", "dev/tmp.txt");
        assertEquals(DecisionType.REVIEW, delete.getDecision());
        assertEquals("review-delete", delete.getPolicyRuleId());

        AuditLog secret = audit(session, "filesystem", "READ", ".env");
        assertEquals(DecisionType.DENY, secret.getDecision());
        assertEquals(1, secret.getPolicyVersion());
        assertEquals("deny-secret-resources", secret.getPolicyRuleId());

        mockMvc.perform(get("/api/v1/audit/" + secret.getRequestId())
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.policyVersion").value(1))
                .andExpect(jsonPath("$.policyRuleId").value("deny-secret-resources"));
    }

    @Test
    @DisplayName("A Risk Engine escalation keeps the policy rule that decided the base outcome")
    void escalationKeepsRule() throws Exception {
        when(riskEngineClient.assessRisk(any(), any(), any()))
                .thenReturn(new RiskAssessment(70, RiskTier.HIGH, List.of(), "HIGH risk", true));
        AuditLog read = audit("p1-" + UUID.randomUUID(), "filesystem", "READ", "src/Main.java");
        assertEquals(DecisionType.REVIEW, read.getDecision());
        assertEquals(1, read.getPolicyVersion());
        assertEquals("allow-read", read.getPolicyRuleId());
    }

    @Test
    @DisplayName("Authorization and content-inspection denials were not decided by policy: both columns NULL")
    void nonPolicyDenials() throws Exception {
        AuditLog unauthorized = audit("p1-" + UUID.randomUUID(), "egress", "READ", "src/Main.java");
        assertEquals(DecisionType.DENY, unauthorized.getDecision());
        assertNull(unauthorized.getPolicyVersion());
        assertNull(unauthorized.getPolicyRuleId());

        AuditLog inspected = audit("p1-" + UUID.randomUUID(), "filesystem", "WRITE",
                "out/AKIA" + "IOSFODNN7EXAMPLE.txt");
        assertEquals(DecisionType.DENY, inspected.getDecision());
        assertNull(inspected.getPolicyVersion());
        assertNull(inspected.getPolicyRuleId());
    }

    @Test
    @DisplayName("Activating a new version changes the next gateway decision without a restart, and is recorded")
    void activationTakesEffect() throws Exception {
        String session = "p1-" + UUID.randomUUID();
        assertEquals(DecisionType.ALLOW, audit(session, "filesystem", "WRITE", "reports/q3.md").getDecision());

        String yaml = BundledPolicy.yaml().replace("rules:\n", """
                rules:
                  - id: review-report-writes
                    description: Reports are published; a human checks them first.
                    match:
                      actions: [WRITE]
                      tools: [filesystem]
                      resource:
                        startsWith: ["reports/"]
                    decision: REVIEW
                    riskScore: 40
                    resourceSensitivity: SENSITIVE
                    reason: Writing a published report requires review.
                """);
        String created = mockMvc.perform(post("/api/v1/policies")
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("yaml", yaml))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        int version = objectMapper.readTree(created).get("version").asInt();
        mockMvc.perform(post("/api/v1/policies/" + version + "/activate")
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"activatedBy\":\"test\"}"))
                .andExpect(status().isOk());

        AuditLog after = audit(session, "filesystem", "WRITE", "reports/q3.md");
        assertEquals(DecisionType.REVIEW, after.getDecision());
        assertEquals(version, after.getPolicyVersion());
        assertEquals("review-report-writes", after.getPolicyRuleId());
        assertEquals(40, after.getRiskScore());

        AuditLog other = audit(session, "filesystem", "WRITE", "src/App.java");
        assertEquals(version, other.getPolicyVersion());
        assertEquals("allow-write", other.getPolicyRuleId());
    }

    @Test
    @DisplayName("A REVIEW request is DENY after a signed-in admin activates a stricter policy, without a restart")
    void reviewBecomesDeny() throws Exception {
        operatorRepository.deleteAll();
        OperatorTestSupport support = new OperatorTestSupport(mockMvc, operatorRepository, passwordEncoder);
        support.create("policy-admin@example.test", "Policy Admin", OperatorRole.ADMIN);
        MockHttpSession admin = support.login("policy-admin@example.test");

        AuditLog before = audit("p1-" + UUID.randomUUID(), "filesystem", "DELETE", "dev/tmp.txt");
        assertEquals(DecisionType.REVIEW, before.getDecision());
        assertEquals("review-delete", before.getPolicyRuleId());

        String yaml = BundledPolicy.yaml().replace("rules:\n", """
                rules:
                  - id: deny-all-deletes
                    description: Nothing is deleted this week.
                    match:
                      actions: [DELETE]
                    decision: DENY
                    riskScore: 92
                    resourceSensitivity: CRITICAL
                    reason: Deletes are switched off.
                """);
        String created = mockMvc.perform(post("/api/v1/policies").session(admin).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of("yaml", yaml))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        int version = objectMapper.readTree(created).get("version").asInt();
        // A draft alone changes nothing.
        assertEquals(DecisionType.REVIEW, audit("p1-" + UUID.randomUUID(), "filesystem", "DELETE", "dev/tmp.txt").getDecision());

        mockMvc.perform(post("/api/v1/policies/" + version + "/activate").session(admin).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                                "expectedSha256", objectMapper.readTree(created).get("sha256").asText(), "expectedActiveVersion", 1))))
                .andExpect(status().isOk());

        AuditLog after = audit("p1-" + UUID.randomUUID(), "filesystem", "DELETE", "dev/tmp.txt");
        assertEquals(DecisionType.DENY, after.getDecision());
        assertEquals(version, after.getPolicyVersion());
        assertEquals("deny-all-deletes", after.getPolicyRuleId());
        operatorRepository.deleteAll();
    }
}
