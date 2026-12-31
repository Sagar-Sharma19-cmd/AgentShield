package com.agentshield.adminaudit;

import com.agentshield.security.AdminApiKeyAuthenticationFilter;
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

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Phase L1: the admin audit log is written for admin actions, chained, verifiable, and tampering is detected. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AdminAuditIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private AdminAuditService service;
    @Autowired private AdminAuditRepository repository;
    @Autowired private JdbcTemplate jdbc;

    @Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;

    @BeforeEach
    void setUp() {
        // Other test classes append rows to the same database; start each test from an empty chain.
        jdbc.update("DELETE FROM admin_audit_log");
    }

    private List<Long> ids() {
        return jdbc.queryForList("SELECT id FROM admin_audit_log ORDER BY id", Long.class);
    }

    @Test
    @DisplayName("Admin-key actions are audited as 'admin-key', newest first, and the chain verifies as intact")
    void actionsAreAuditedAndChained() throws Exception {
        String agentName = "audited-" + UUID.randomUUID();
        String agentId = com.jayway.jsonpath.JsonPath.read(mockMvc.perform(post("/api/v1/agents")
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + agentName + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        String rotatedKey = com.jayway.jsonpath.JsonPath.read(mockMvc.perform(post("/api/v1/agents/{id}/rotate-key", agentId)
                        .header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.apiKey");
        mockMvc.perform(patch("/api/v1/agents/{id}/status", agentId).header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"SUSPENDED\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(patch("/api/v1/agents/{id}/status", agentId).header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"REVOKED\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/admin-audit").param("verify", "true").header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(4))
                .andExpect(jsonPath("$.items[0].action").value("AGENT_REVOKED"))
                .andExpect(jsonPath("$.items[1].action").value("AGENT_SUSPENDED"))
                .andExpect(jsonPath("$.items[2].action").value("AGENT_KEY_ROTATED"))
                .andExpect(jsonPath("$.items[3].action").value("AGENT_CREATED"))
                .andExpect(jsonPath("$.items[3].actor").value("admin-key"))
                .andExpect(jsonPath("$.items[3].target").value(agentId))
                .andExpect(jsonPath("$.items[3].prevHash").value(AdminAuditHasher.GENESIS))
                .andExpect(jsonPath("$.verification.intact").value(true))
                .andExpect(jsonPath("$.verification.checkedRows").value(4))
                .andExpect(jsonPath("$.verification.firstBrokenId").doesNotExist());

        // The rotated key (or any part of its secret) is never written to the log.
        String secretPart = rotatedKey.substring(rotatedKey.length() - 20);
        jdbc.queryForList("SELECT * FROM admin_audit_log").forEach(row -> row.values().forEach(v ->
                assertEquals(false, String.valueOf(v).contains(secretPart), "agent key material in admin audit log")));
        // Without verify=true, no verification is computed.
        mockMvc.perform(get("/api/v1/admin-audit").header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(jsonPath("$.verification").doesNotExist());
    }

    @Test
    @DisplayName("Tamper test: editing a row's detail is reported at that row")
    void editedRowDetected() {
        for (int i = 0; i < 5; i++) service.recordAs("tester@example.test", AdminAction.GRANT_CREATED, "t" + i, "d" + i);
        List<Long> ids = ids();
        assertEquals(true, service.verify().intact());

        jdbc.update("UPDATE admin_audit_log SET detail = 'rewritten' WHERE id = ?", ids.get(2));

        ChainVerification result = service.verify();
        assertEquals(false, result.intact());
        assertEquals(ids.get(2), result.firstBrokenId());
        assertEquals(3, result.checkedRows());
    }

    @Test
    @DisplayName("Tamper test: deleting a row is reported at the row after it; recomputing that row's hash does not hide it")
    void deletedRowDetected() {
        for (int i = 0; i < 5; i++) service.recordAs("tester@example.test", AdminAction.GRANT_REVOKED, "t" + i, null);
        List<Long> ids = ids();
        jdbc.update("DELETE FROM admin_audit_log WHERE id = ?", ids.get(1));

        ChainVerification result = service.verify();
        assertEquals(false, result.intact());
        assertEquals(ids.get(2), result.firstBrokenId());

        // An attacker who rewrites a row AND recomputes its own hash still breaks the link to the next row.
        jdbc.update("DELETE FROM admin_audit_log");
        for (int i = 0; i < 3; i++) service.recordAs("tester@example.test", AdminAction.LOGOUT, "t" + i, null);
        List<Long> fresh = ids();
        var row = jdbc.queryForMap("SELECT * FROM admin_audit_log WHERE id = ?", fresh.get(0));
        Instant at = ((java.sql.Timestamp) jdbc.queryForObject("SELECT at FROM admin_audit_log WHERE id = ?",
                java.sql.Timestamp.class, fresh.get(0))).toInstant();
        String forged = AdminAuditHasher.hash((String) row.get("PREV_HASH"), at, "someone-else", "LOGOUT", "t0", null);
        jdbc.update("UPDATE admin_audit_log SET actor = 'someone-else', hash = ? WHERE id = ?", forged, fresh.get(0));
        ChainVerification forgedResult = service.verify();
        assertEquals(false, forgedResult.intact());
        assertEquals(fresh.get(1), forgedResult.firstBrokenId());
    }

    @Test
    @DisplayName("Hash encoding is unambiguous: moving text between fields changes the hash")
    void hashIsUnambiguous() {
        Instant at = Instant.parse("2026-11-27T10:00:00.123456789Z");
        String a = AdminAuditHasher.hash(AdminAuditHasher.GENESIS, at, "ab", "c", null, null);
        String b = AdminAuditHasher.hash(AdminAuditHasher.GENESIS, at, "a", "bc", null, null);
        String c = AdminAuditHasher.hash(AdminAuditHasher.GENESIS, at, "a", "bc", "", null);
        assertNotEquals(a, b);
        assertNotEquals(b, c);
        // Sub-microsecond precision is dropped, as PostgreSQL would.
        assertEquals(a, AdminAuditHasher.hash(AdminAuditHasher.GENESIS, Instant.parse("2026-11-27T10:00:00.123456Z"), "ab", "c", null, null));
    }

    @Test
    @DisplayName("Rows round-trip through the database with hashes that recompute")
    void storedRowsRecompute() {
        service.recordAs("x@example.test", AdminAction.POLICY_ACTIVATED, "version 2", "previous 1, label demo");
        AdminAuditEntry stored = repository.findTopByOrderByIdDesc().orElseThrow();
        assertEquals(stored.getHash(), AdminAuditHasher.hash(stored));
    }
}
