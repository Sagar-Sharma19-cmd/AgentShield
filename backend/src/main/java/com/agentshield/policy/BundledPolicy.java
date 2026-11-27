package com.agentshield.policy;

import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;

/**
 * The policy bundled with the application (src/main/resources/policies/default-policy.yaml). It is the content of
 * policy version 1 (seeded by V15) and the fail-safe fallback when the database has no valid ACTIVE policy.
 * Loaded as version {@value #VERSION}, so an audit row decided by the fallback is recognisable.
 */
public final class BundledPolicy {

    /** Version recorded for decisions made by the bundled fallback (never a database version). */
    public static final int VERSION = 0;
    static final String RESOURCE = "policies/default-policy.yaml";

    private BundledPolicy() {
    }

    public static String yaml() {
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException("The bundled policy " + RESOURCE + " is missing", e);
        }
    }

    /** The bundled policy, compiled. Fails (and so stops startup) only if the shipped file itself is broken. */
    public static CompiledPolicy load() {
        try {
            return PolicyParser.parse(yaml(), VERSION);
        } catch (PolicyValidationException e) {
            throw new IllegalStateException("The bundled policy " + RESOURCE + " is not valid: " + e.errors(), e);
        }
    }
}
