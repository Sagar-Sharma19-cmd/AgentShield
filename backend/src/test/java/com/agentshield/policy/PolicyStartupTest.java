package com.agentshield.policy;

import com.agentshield.inspection.ArgumentLimits;
import com.agentshield.inspection.ContentInspector;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;

import java.time.Clock;
import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * P1 startup: the ACTIVE database version is installed; when it is missing, duplicated, tampered with, invalid or
 * unsafe, or the database cannot be read, the bundled default (version 0) is installed instead. Never "allow all".
 */
class PolicyStartupTest {

    private PolicyVersionRepository versions;
    private PolicyEngine engine;
    private PolicyService service;

    @BeforeEach
    void setUp() {
        versions = mock(PolicyVersionRepository.class);
        // Start from something that is neither the bundled default nor the database version.
        engine = new PolicyEngine(PolicyParser.parse("rules: []\ndefault: {decision: DENY, riskScore: 1, "
                + "resourceSensitivity: SENSITIVE, reason: placeholder}\n", 999));
        service = new PolicyService(versions, mock(PolicyActivationRepository.class), engine,
                mock(ContentInspector.class), mock(ArgumentLimits.class), new PolicyFourEyes(false), mock(PlatformTransactionManager.class),
                Clock.systemUTC());
    }

    private static PolicyVersion active(int number, String yaml, String sha256) {
        PolicyVersion version = new PolicyVersion(number, yaml, sha256, null, new PolicyActor("test", null), Instant.now());
        version.activate(Instant.now());
        return version;
    }

    private void assertBundledInstalled() {
        assertEquals(BundledPolicy.VERSION, engine.activePolicy().version());
        assertEquals(PolicyParser.sha256(BundledPolicy.yaml()), engine.activePolicy().sha256());
    }

    @Test
    @DisplayName("A valid ACTIVE version is installed with its own version number")
    void validActive() {
        String yaml = BundledPolicy.yaml();
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenReturn(List.of(active(4, yaml, PolicyParser.sha256(yaml))));
        service.loadActivePolicy();
        assertEquals(4, engine.activePolicy().version());
    }

    @Test
    @DisplayName("No ACTIVE version: bundled default")
    void missingActive() {
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenReturn(List.of());
        service.loadActivePolicy();
        assertBundledInstalled();
    }

    @Test
    @DisplayName("Two ACTIVE versions: bundled default")
    void twoActive() {
        String yaml = BundledPolicy.yaml();
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenReturn(List.of(active(2, yaml, PolicyParser.sha256(yaml)),
                active(3, yaml, PolicyParser.sha256(yaml))));
        service.loadActivePolicy();
        assertBundledInstalled();
    }

    @Test
    @DisplayName("Invalid YAML in the ACTIVE version: bundled default")
    void invalidActive() {
        String yaml = "rules: [\n";
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenReturn(List.of(active(5, yaml, PolicyParser.sha256(yaml))));
        service.loadActivePolicy();
        assertBundledInstalled();
    }

    @Test
    @DisplayName("Text changed without its hash (tampering): bundled default")
    void hashMismatch() {
        String yaml = BundledPolicy.yaml();
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenReturn(List.of(active(6, yaml + "\n", PolicyParser.sha256(yaml))));
        service.loadActivePolicy();
        assertBundledInstalled();
    }

    @Test
    @DisplayName("An ACTIVE version that breaks an invariant (allow everything): bundled default, never allow-all")
    void unsafeActive() {
        String allowAll = "rules: []\ndefault: {decision: ALLOW, riskScore: 0, resourceSensitivity: PUBLIC, reason: all}\n";
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenReturn(List.of(active(7, allowAll, PolicyParser.sha256(allowAll))));
        service.loadActivePolicy();
        assertBundledInstalled();
    }

    @Test
    @DisplayName("Database error: bundled default")
    void databaseDown() {
        when(versions.findByStatus(PolicyStatus.ACTIVE)).thenThrow(new IllegalStateException("connection refused"));
        service.loadActivePolicy();
        assertBundledInstalled();
    }
}
