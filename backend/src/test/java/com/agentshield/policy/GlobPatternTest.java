package com.agentshield.policy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

class GlobPatternTest {

    @ParameterizedTest(name = "{0} ~ {1} = {2}")
    @CsvSource({
            "*.pem, server.pem, true",
            "*.pem, certs/server.pem, false",
            "**/*.pem, certs/server.pem, true",
            "**.pem, certs/server.pem, true",
            "infra/**, infra/a/b/main.tf, true",
            "infra/*, infra/a/main.tf, false",
            "infra/?.tf, infra/a.tf, true",
            "infra/?.tf, infra/ab.tf, false",
            "infra/?.tf, infra//.tf, false",
            "docs/**/*.md, docs/a/b/guide.md, true",
            "docs/**/*.md, docs/guide.md, false",
            "docs/**, docs/, true",
            "*, '', true",
            "a*b*c, axxbyyc, true",
            "a*b*c, axxbyy, false",
            "PROD/*, prod/db, true",
    })
    void matches(String pattern, String resource, boolean expected) {
        assertEquals(expected, new GlobPattern(pattern).matches(resource));
    }

    @Test
    @DisplayName("Pathological pattern runs in linear-ish time (no backtracking blow-up)")
    void noCatastrophicBacktracking() {
        GlobPattern hostile = new GlobPattern("*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*b");
        String resource = "a".repeat(1024);
        assertTimeoutPreemptively(java.time.Duration.ofMillis(500), () -> assertFalse(hostile.matches(resource)));
    }
}
