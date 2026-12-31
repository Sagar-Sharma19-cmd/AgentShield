package com.agentshield.config;

import com.agentshield.policy.BundledPolicy;
import com.agentshield.policy.PolicyParser;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * V15 on a clean database: the policy tables exist, version 1 is the bundled default byte for byte (text and hash),
 * ACTIVE, with one seed activation, and the new constraints hold. Old audit rows keep NULL policy columns.
 * Own in-memory H2 database. (The PostgreSQL partial unique index is not exercised here: H2 has no partial index.)
 */
class PolicyMigrationTest {

    @Test
    @DisplayName("Clean database migrates to V15 with policy version 1 seeded from the bundled YAML")
    void cleanDatabaseSeedsVersionOne() {
        DriverManagerDataSource dataSource = new DriverManagerDataSource(
                "jdbc:h2:mem:v15_" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1", "sa", "");
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        flyway(dataSource, "14").migrate();
        UUID oldAudit = insertAudit(jdbc);

        assertEquals(1, flyway(dataSource, "15").migrate().migrationsExecuted);

        Map<String, Object> seed = jdbc.queryForMap("SELECT * FROM policy_versions");
        assertEquals(1, seed.get("VERSION"));
        assertEquals("ACTIVE", seed.get("STATUS"));
        assertEquals("system", seed.get("CREATED_BY"));
        assertEquals(BundledPolicy.yaml(), seed.get("YAML"));
        assertEquals(PolicyParser.sha256(BundledPolicy.yaml()), seed.get("SHA256"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM policy_activations WHERE to_version = 1 "
                + "AND from_version IS NULL AND kind = 'ACTIVATE'", Integer.class));

        assertNull(jdbc.queryForObject("SELECT policy_version FROM audit_logs WHERE id = ?", Integer.class, oldAudit));
        assertNull(jdbc.queryForObject("SELECT policy_rule_id FROM audit_logs WHERE id = ?", String.class, oldAudit));
        jdbc.update("UPDATE audit_logs SET policy_version = 1, policy_rule_id = 'allow-read' WHERE id = ?", oldAudit);

        // Constraints: version and rule together, valid status/kind, unique version, ACTIVE needs activated_at.
        assertThrows(Exception.class, () -> jdbc.update("UPDATE audit_logs SET policy_rule_id = NULL WHERE id = ?", oldAudit));
        assertThrows(Exception.class, () -> jdbc.update("UPDATE audit_logs SET policy_version = -1 WHERE id = ?", oldAudit));
        assertThrows(Exception.class, () -> jdbc.update("UPDATE policy_versions SET status = 'LIVE'"));
        assertThrows(Exception.class, () -> jdbc.update("UPDATE policy_versions SET activated_at = NULL"));
        assertThrows(Exception.class, () -> insertVersion(jdbc, 1));
        assertThrows(Exception.class, () -> insertVersion(jdbc, 0));
        insertVersion(jdbc, 2);
        assertThrows(Exception.class, () -> jdbc.update("INSERT INTO policy_activations (id, from_version, to_version, "
                + "activated_by, activated_at, kind) VALUES (?, 1, 2, 'x', CURRENT_TIMESTAMP, 'UNDO')", UUID.randomUUID()));
        // to_version must name an existing version.
        assertThrows(Exception.class, () -> jdbc.update("INSERT INTO policy_activations (id, from_version, to_version, "
                + "activated_by, activated_at, kind) VALUES (?, 1, 99, 'x', CURRENT_TIMESTAMP, 'ACTIVATE')", UUID.randomUUID()));
    }

    private static void insertVersion(JdbcTemplate jdbc, int version) {
        jdbc.update("INSERT INTO policy_versions (id, version, yaml, sha256, status, created_by, created_at, updated_at) "
                + "VALUES (?, ?, 'rules: []', 'x', 'DRAFT', 't', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                UUID.randomUUID(), version);
    }

    private static Flyway flyway(DriverManagerDataSource dataSource, String target) {
        return Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .placeholders(Map.of("json_type", "JSON", "one_active_policy_index",
                        "CREATE INDEX idx_policy_versions_one_active ON policy_versions (status)"))
                .target(target).load();
    }

    private static UUID insertAudit(JdbcTemplate jdbc) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO audit_logs (id, request_id, agent_id, session_id, tool, action, resource, resource_sensitivity,
                    decision, risk_score, reason, action_outcome, authorization_result, escalated_by, timestamp)
                VALUES (?, ?, 'legacy-agent', 's-1', 'filesystem', 'READ', 'notes/plan.md', 'INTERNAL',
                    'ALLOW', 10, 'r', 'ALLOWED', 'AUTHORIZED', 'NONE', ?)
                """, id, UUID.randomUUID(), Timestamp.from(Instant.parse("2026-11-12T10:00:00Z")));
        return id;
    }
}
