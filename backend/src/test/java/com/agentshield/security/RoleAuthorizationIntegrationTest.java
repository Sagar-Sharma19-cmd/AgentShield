package com.agentshield.security;

import com.agentshield.agent.Agent;
import com.agentshield.agent.AgentRepository;
import com.agentshield.agent.AgentService;
import com.agentshield.auth.OperatorTestSupport;
import com.agentshield.dto.AgentCreateRequest;
import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;
import com.agentshield.model.ReviewStatus;
import com.agentshield.model.RiskTier;
import com.agentshield.model.ToolType;
import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import com.agentshield.permission.AgentToolPermission;
import com.agentshield.permission.AgentToolPermissionRepository;
import com.agentshield.review.ReviewRequest;
import com.agentshield.review.ReviewRequestRepository;
import com.agentshield.tool.Tool;
import com.agentshield.tool.ToolRepository;
import org.junit.jupiter.api.BeforeEach;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static com.agentshield.auth.OperatorTestSupport.xsrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase L1 role rules, enforced in the backend: VIEWER = every GET; REVIEWER = VIEWER + start/approve/reject;
 * ADMIN = everything. The admin key is ADMIN. Each case is checked with a real signed-in session.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RoleAuthorizationIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private OperatorRepository operatorRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private AgentService agentService;
    @Autowired private AgentRepository agentRepository;
    @Autowired private ToolRepository toolRepository;
    @Autowired private AgentToolPermissionRepository permissionRepository;
    @Autowired private ReviewRequestRepository reviewRequestRepository;
    @Autowired private JdbcTemplate jdbc;

    @Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;

    private Map<OperatorRole, MockHttpSession> sessions;

    @BeforeEach
    void setUp() throws Exception {
        operatorRepository.deleteAll();
        sessions = new OperatorTestSupport(mockMvc, operatorRepository, passwordEncoder).sessionsForAllRoles();
    }

    /** Fresh fixtures per request, so one role's change never affects another role's case. */
    private record Fixture(UUID agentId, UUID toolId, UUID permissionId) {
    }

    private Fixture fixture() {
        UUID agentId = agentService.registerAgent(new AgentCreateRequest("role-agent-" + UUID.randomUUID(), null)).id();
        Agent agent = agentRepository.findById(agentId).orElseThrow();
        Tool tool = toolRepository.save(new Tool("role-tool-" + UUID.randomUUID(), null, ToolType.FILESYSTEM));
        AgentToolPermission grant = permissionRepository.save(new AgentToolPermission(agent, tool, Set.of(ActionType.READ), true));
        return new Fixture(agentId, tool.getId(), grant.getId());
    }

    private record Case(String name, Supplier<MockHttpServletRequestBuilder> request) {
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder b, String body) {
        return b.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private List<Case> readCases() {
        Fixture f = fixture();
        return List.of(
                new Case("GET /agents", () -> get("/api/v1/agents")),
                new Case("GET /agents/{id}", () -> get("/api/v1/agents/{id}", f.agentId())),
                new Case("GET /tools", () -> get("/api/v1/tools")),
                new Case("GET /permissions/agent/{id}", () -> get("/api/v1/permissions/agent/{id}", f.agentId())),
                new Case("GET /reviews", () -> get("/api/v1/reviews").param("status", "PENDING")),
                new Case("GET /audit", () -> get("/api/v1/audit")),
                new Case("GET /policies", () -> get("/api/v1/policies")),
                new Case("GET /policies/active", () -> get("/api/v1/policies/active")),
                new Case("GET /policies/state", () -> get("/api/v1/policies/state")),
                new Case("GET /policies/activations", () -> get("/api/v1/policies/activations")),
                new Case("GET /auth/me", () -> get("/api/v1/auth/me")));
    }

    /** ADMIN-only operations. Built lazily so each role gets its own fixture. */
    private List<Case> adminCases() {
        Fixture f = fixture();
        return List.of(
                new Case("POST /agents", () -> json(post("/api/v1/agents"), "{\"name\":\"new-" + UUID.randomUUID() + "\"}")),
                new Case("PATCH /agents/{id}/status", () -> json(patch("/api/v1/agents/{id}/status", f.agentId()), "{\"status\":\"SUSPENDED\"}")),
                new Case("POST /agents/{id}/rotate-key", () -> post("/api/v1/agents/{id}/rotate-key", f.agentId())),
                new Case("POST /tools", () -> json(post("/api/v1/tools"), "{\"name\":\"t-" + UUID.randomUUID() + "\",\"toolType\":\"FILESYSTEM\"}")),
                new Case("PATCH /tools/{id}/status", () -> json(patch("/api/v1/tools/{id}/status", f.toolId()), "{\"status\":\"DISABLED\"}")),
                new Case("POST /permissions", () -> json(post("/api/v1/permissions"),
                        "{\"agentId\":\"" + f.agentId() + "\",\"toolId\":\"" + f.toolId() + "\",\"allowedActions\":[\"READ\",\"WRITE\"]}")),
                new Case("DELETE /permissions/{id}", () -> delete("/api/v1/permissions/{id}", f.permissionId())),
                new Case("POST /policies (draft)", () -> json(post("/api/v1/policies"), "{\"yaml\":\"x: 1\",\"createdBy\":\"t\"}")),
                new Case("POST /policies/validate", () -> json(post("/api/v1/policies/validate"), "{\"yaml\":\"x: 1\"}")),
                new Case("PUT /policies/{v}", () -> json(put("/api/v1/policies/999999"), "{\"yaml\":\"x: 1\"}")),
                new Case("POST /policies/1/test", () -> json(post("/api/v1/policies/1/test"), "[]")),
                // A version that does not exist: ADMIN gets 404, so the shared test database's ACTIVE policy never changes.
                new Case("POST /policies/{v}/activate", () -> json(post("/api/v1/policies/999999/activate"), "{\"activatedBy\":\"t\"}")),
                new Case("GET /operators", () -> get("/api/v1/operators")),
                new Case("POST /operators", () -> json(post("/api/v1/operators"), "{\"email\":\"n-" + UUID.randomUUID()
                        + "@example.test\",\"displayName\":\"N\",\"role\":\"VIEWER\",\"password\":\"a-long-initial-password\"}")),
                new Case("PATCH /operators/{id}", () -> json(patch("/api/v1/operators/{id}", UUID.randomUUID()), "{\"role\":\"VIEWER\"}")),
                new Case("GET /admin-audit", () -> get("/api/v1/admin-audit")));
    }

    private int statusFor(MockHttpServletRequestBuilder request, MockHttpSession session) throws Exception {
        return mockMvc.perform(request.session(session).with(xsrf())).andReturn().getResponse().getStatus();
    }

    private int statusWithKey(MockHttpServletRequestBuilder request) throws Exception {
        return mockMvc.perform(request.header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andReturn().getResponse().getStatus();
    }

    @Test
    @DisplayName("VIEWER, REVIEWER and ADMIN can all read (every GET -> 200)")
    void everyRoleCanRead() throws Exception {
        List<String> failures = new ArrayList<>();
        for (OperatorRole role : OperatorRole.values()) {
            for (Case c : readCases()) {
                int s = statusFor(c.request().get(), sessions.get(role));
                if (s != 200) failures.add(role + " " + c.name() + " -> " + s);
            }
        }
        assertTrue(failures.isEmpty(), String.join("\n", failures));
    }

    @Test
    @DisplayName("VIEWER and REVIEWER get 403 on every ADMIN-only endpoint; ADMIN and the admin key are never 401/403")
    void adminOnlyEndpoints() throws Exception {
        List<String> failures = new ArrayList<>();
        for (OperatorRole role : List.of(OperatorRole.VIEWER, OperatorRole.REVIEWER)) {
            for (Case c : adminCases()) {
                int s = statusFor(c.request().get(), sessions.get(role));
                if (s != 403) failures.add(role + " " + c.name() + " -> " + s + " (expected 403)");
            }
            // Rollback would change the shared ACTIVE policy, so it is only checked on the refused side.
            int s = statusFor(json(post("/api/v1/policies/rollback"), "{\"activatedBy\":\"t\"}"), sessions.get(role));
            if (s != 403) failures.add(role + " POST /policies/rollback -> " + s + " (expected 403)");
        }
        for (Case c : adminCases()) {
            int s = statusFor(c.request().get(), sessions.get(OperatorRole.ADMIN));
            if (s == 401 || s == 403) failures.add("ADMIN " + c.name() + " -> " + s);
        }
        for (Case c : adminCases()) {
            int s = statusWithKey(c.request().get());
            if (s == 401 || s == 403) failures.add("admin key " + c.name() + " -> " + s);
        }
        assertTrue(failures.isEmpty(), String.join("\n", failures));
    }

    @Test
    @DisplayName("Reviews: VIEWER cannot start/approve/reject (403); REVIEWER and ADMIN can")
    void reviewActionsByRole() throws Exception {
        ReviewRequest forViewer = persistPending();
        for (String action : List.of("start", "approve", "reject")) {
            mockMvc.perform(json(post("/api/v1/reviews/{id}/" + action, forViewer.getId()), "{\"note\":\"n\"}")
                            .session(sessions.get(OperatorRole.VIEWER)).with(xsrf()))
                    .andExpect(status().isForbidden());
        }
        assertEquals(ReviewStatus.PENDING, reviewRequestRepository.findById(forViewer.getId()).orElseThrow().getStatus());

        for (OperatorRole role : List.of(OperatorRole.REVIEWER, OperatorRole.ADMIN)) {
            ReviewRequest r = persistPending();
            mockMvc.perform(post("/api/v1/reviews/{id}/start", r.getId()).session(sessions.get(role)).with(xsrf()))
                    .andExpect(status().isOk());
            mockMvc.perform(json(post("/api/v1/reviews/{id}/approve", r.getId()), "{}").session(sessions.get(role)).with(xsrf()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));

            ReviewRequest r2 = persistPending();
            mockMvc.perform(post("/api/v1/reviews/{id}/start", r2.getId()).session(sessions.get(role)).with(xsrf()))
                    .andExpect(status().isOk());
            mockMvc.perform(json(post("/api/v1/reviews/{id}/reject", r2.getId()), "{\"note\":\"Not this time.\"}")
                            .session(sessions.get(role)).with(xsrf()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
        }
    }

    @Test
    @DisplayName("Session reviewer: the operator's display name is recorded and a typed reviewer is ignored")
    void reviewerComesFromSession() throws Exception {
        MockHttpSession reviewer = sessions.get(OperatorRole.REVIEWER);
        ReviewRequest approved = persistPending();
        mockMvc.perform(post("/api/v1/reviews/{id}/start", approved.getId()).session(reviewer).with(xsrf()));
        mockMvc.perform(json(post("/api/v1/reviews/{id}/approve", approved.getId()),
                        "{\"reviewer\":\"Mallory\",\"note\":\"Looks fine.\"}").session(reviewer).with(xsrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reviewer").value("Test reviewer"));

        ReviewRequest rejected = persistPending();
        mockMvc.perform(post("/api/v1/reviews/{id}/start", rejected.getId()).session(reviewer).with(xsrf()));
        mockMvc.perform(json(post("/api/v1/reviews/{id}/reject", rejected.getId()),
                        "{\"reviewer\":\"Mallory\",\"note\":\"No.\"}").session(reviewer).with(xsrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reviewer").value("Test reviewer"));

        assertEquals("Test reviewer", reviewRequestRepository.findById(approved.getId()).orElseThrow().getReviewer());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM admin_audit_log WHERE action = 'REVIEW_APPROVED' "
                + "AND actor = 'reviewer@example.test' AND target = ?", Integer.class, approved.getId().toString()));
    }

    @Test
    @DisplayName("Admin key keeps today's review behaviour: the typed reviewer is recorded and required")
    void adminKeyReviewerTyped() throws Exception {
        ReviewRequest r = persistPending();
        mockMvc.perform(post("/api/v1/reviews/{id}/start", r.getId()).header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey));
        mockMvc.perform(json(post("/api/v1/reviews/{id}/approve", r.getId()), "{\"note\":\"x\"}")
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.reviewer").value("reviewer is required"));
        mockMvc.perform(json(post("/api/v1/reviews/{id}/approve", r.getId()), "{\"reviewer\":\"alice\"}")
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reviewer").value("alice"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM admin_audit_log WHERE action = 'REVIEW_APPROVED' "
                + "AND actor = 'admin-key' AND target = ?", Integer.class, r.getId().toString()));
    }

    private ReviewRequest persistPending() {
        Instant now = Instant.now();
        return reviewRequestRepository.save(ReviewRequest.builder()
                .requestId(UUID.randomUUID())
                .agentId("research-agent")
                .sessionId("session-1")
                .tool("filesystem")
                .action(ActionType.DELETE)
                .resource("dev/temp-file.log")
                .resourceSensitivity(ResourceSensitivity.SENSITIVE)
                .riskScore(70)
                .riskTier(RiskTier.HIGH)
                .originalDecision(DecisionType.REVIEW)
                .status(ReviewStatus.PENDING)
                .reason("DELETE action on non-production resource requires human review.")
                .createdAt(now)
                .updatedAt(now)
                .expiresAt(now.plusSeconds(1800))
                .build());
    }
}
