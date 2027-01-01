package com.agentshield.config;

import com.agentshield.agent.PostgresTestDatabaseGuard;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * V18 on a database that already has policy versions and activations: one migration, every old value unchanged, the new
 * columns NULL and writable. Runs on H2 always, and on PostgreSQL (in its own schema, dropped afterwards) when
 * AGENTSHIELD_PG_TEST_URL names a disposable "_test" database.
 */
class PolicyOperatorMigrationTest {

    private static final List<String> VERSION_COLUMNS = List.of("created_by_operator_id", "last_edited_by",
            "last_edited_by_operator_id", "last_edited_at");

    @Test
    @DisplayName("V18 on an existing H2 database: additive and nullable")
    void h2() {
        DriverManagerDataSource dataSource = new DriverManagerDataSource(
                "jdbc:h2:mem:v18_" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1", "sa", "");
        Map<String, String> placeholders = Map.of("json_type", "JSON", "one_active_policy_index",
                "CREATE INDEX idx_policy_versions_one_active ON policy_versions (status)");
        migrateExisting(dataSource, null, placeholders);
    }

    @Test
    @DisplayName("V18 on an existing PostgreSQL database: additive and nullable")
    @EnabledIfEnvironmentVariable(named = "AGENTSHIELD_PG_TEST_URL", matches = ".+")
    void postgres() {
        String url = System.getenv("AGENTSHIELD_PG_TEST_URL");
        PostgresTestDatabaseGuard.requireDisposableTestDatabase(url);
        String schema = "v18_" + UUID.randomUUID().toString().replace("-", "");
        DriverManagerDataSource dataSource = new DriverManagerDataSource(
                url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema,
                System.getenv("AGENTSHIELD_PG_TEST_USER"), System.getenv("AGENTSHIELD_PG_TEST_PASSWORD"));
        Map<String, String> placeholders = Map.of("json_type", "jsonb", "one_active_policy_index",
                "CREATE UNIQUE INDEX idx_policy_versions_one_active ON policy_versions (status) WHERE status = 'ACTIVE'");
        try {
            migrateExisting(dataSource, schema, placeholders);
        } finally {
            new JdbcTemplate(dataSource).execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    private static void migrateExisting(DriverManagerDataSource dataSource, String schema, Map<String, String> placeholders) {
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        flyway(dataSource, schema, placeholders, "17").migrate();
        jdbc.update("INSERT INTO policy_versions (id, version, yaml, sha256, status, note, created_by, created_at, updated_at) "
                + "VALUES (?, 2, 'rules: []', 'abc', 'DRAFT', 'old note', 'typed-label', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                UUID.randomUUID());
        List<Map<String, Object>> versions = jdbc.queryForList("SELECT * FROM policy_versions ORDER BY version");
        List<Map<String, Object>> activations = jdbc.queryForList("SELECT * FROM policy_activations");
        assertEquals(2, versions.size());
        assertEquals(1, activations.size());

        assertEquals(1, flyway(dataSource, schema, placeholders, "18").migrate().migrationsExecuted);

        List<Map<String, Object>> versionsAfter = jdbc.queryForList("SELECT * FROM policy_versions ORDER BY version");
        for (Map<String, Object> row : versionsAfter) {
            for (String column : VERSION_COLUMNS) {
                assertTrue(row.containsKey(column), column);
                assertNull(row.remove(column), column);
            }
        }
        assertEquals(versions, versionsAfter);
        List<Map<String, Object>> activationsAfter = jdbc.queryForList("SELECT * FROM policy_activations");
        assertNull(activationsAfter.get(0).remove("activated_by_operator_id"));
        assertEquals(activations, activationsAfter);

        // No foreign key: the ids are a record, not a link to an account that must exist.
        UUID operator = UUID.randomUUID();
        assertEquals(1, jdbc.update("UPDATE policy_versions SET created_by_operator_id = ?, last_edited_by = 'Ada', "
                + "last_edited_by_operator_id = ?, last_edited_at = CURRENT_TIMESTAMP WHERE version = 2", operator, operator));
        assertEquals(1, jdbc.update("UPDATE policy_activations SET activated_by_operator_id = ?", operator));
    }

    private static Flyway flyway(DriverManagerDataSource dataSource, String schema, Map<String, String> placeholders,
                                 String target) {
        var configuration = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .placeholders(placeholders).target(target);
        return (schema == null ? configuration : configuration.schemas(schema).createSchemas(true)).load();
    }
}
