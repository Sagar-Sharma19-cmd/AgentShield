package com.agentshield.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Body of POST /api/v1/policies/{version}/activate and /rollback. A label, not an authenticated identity. */
public record PolicyActivateRequest(
        @NotBlank(message = "activatedBy is required")
        @Size(max = 100, message = "activatedBy must be at most 100 characters")
        String activatedBy) {
}
