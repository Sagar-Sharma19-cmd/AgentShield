package com.agentshield.dto;

import jakarta.validation.constraints.Size;

/**
 * Body of POST /api/v1/policies/rollback.
 *
 * @param activatedBy           typed label; required with the admin key, ignored for a signed-in operator
 * @param expectedActiveVersion the version in force the admin saw (0 = bundled default)
 * @param expectedTargetVersion the version the admin was told the rollback restores
 *
 * The two expected values are required for a signed-in operator and optional with the admin key (older clients). A
 * value that no longer holds is a 409.
 */
public record PolicyRollbackRequest(
        @Size(max = 100, message = "activatedBy must be at most 100 characters")
        String activatedBy,
        Integer expectedActiveVersion,
        Integer expectedTargetVersion) {
}
