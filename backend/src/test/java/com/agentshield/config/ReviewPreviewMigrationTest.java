package com.agentshield.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/** V17 on rows written before it. Own in-memory H2 database; PostgreSQL uses jsonb (application.properties). */
class ReviewPreviewMigrationTest {

    private static final Instant CREATED = Instant.parse("2026-11-01T10:00:00Z");

    @Test
    @DisplayName("V17 on a database with reviews: one migration, old rows keep NULL and everything else, JSON is accepted")
    void addsNullablePreview() {
        DriverManagerDataSource dataSource = new DriverManagerDataSource(
                "jdbc:h2:mem:v17_" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1", "sa", "");
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        flyway(dataSource, "16").migrate();
        UUID review = UUID.randomUUID();
        insertReview(jdbc, review);
        Map<String, Object> before = jdbc.queryForMap("SELECT * FROM review_requests WHERE id = ?", review);

        assertEquals(1, flyway(dataSource, "17").migrate().migrationsExecuted);

        Map<String, Object> after = jdbc.queryForMap("SELECT * FROM review_requests WHERE id = ?", review);
        assertNull(after.remove("ARGUMENTS_PREVIEW"));
        assertEquals(before, after);
        jdbc.update("UPDATE review_requests SET arguments_preview = '{\"status\":\"NO_ARGUMENTS\"}' FORMAT JSON WHERE id = ?", review);
    }

    private static Flyway flyway(DriverManagerDataSource dataSource, String target) {
        return Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .placeholders(Map.of("json_type", "JSON", "one_active_policy_index",
                        "CREATE INDEX idx_policy_versions_one_active ON policy_versions (status)")).target(target).load();
    }

    private static void insertReview(JdbcTemplate jdbc, UUID id) {
        jdbc.update("""
                INSERT INTO review_requests (id, request_id, agent_id, session_id, tool, action, resource,
                    resource_sensitivity, risk_score, risk_tier, original_decision, status, reason, created_at, updated_at,
                    expires_at)
                VALUES (?, ?, 'legacy-agent', 's-1', 'filesystem', 'DELETE', 'tmp/x', 'INTERNAL', 60, 'HIGH', 'REVIEW',
                    'PENDING', 'needs review', ?, ?, ?)
                """, id, UUID.randomUUID(), Timestamp.from(CREATED), Timestamp.from(CREATED),
                Timestamp.from(CREATED.plus(Duration.ofMinutes(30))));
    }
}
