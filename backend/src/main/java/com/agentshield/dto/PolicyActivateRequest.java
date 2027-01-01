package com.agentshield.dto;

import jakarta.validation.constraints.Size;

/**
 * Body of POST /api/v1/policies/{version}/activate.
 *
 * @param activatedBy           typed label; required with the admin key, ignored for a signed-in operator
 * @param expectedSha256        sha256 of the version the admin reviewed
 * @param expectedActiveVersion the version in force the admin saw (0 = bundled default)
 *
 * The two expected values are required for a signed-in operator and optional with the admin key (older clients). A
 * value that no longer holds is a 409.
 */
public record PolicyActivateRequest(
        @Size(max = 100, message = "activatedBy must be at most 100 characters")
        String activatedBy,
        @Size(max = 64, message = "expectedSha256 must be at most 64 characters")
        String expectedSha256,
        Integer expectedActiveVersion) {
}
