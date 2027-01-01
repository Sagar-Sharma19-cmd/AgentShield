package com.agentshield.dto;

import com.agentshield.policy.PolicyParser;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Body of POST /api/v1/policies. {@code createdBy} is a typed label (default "admin") used only with the admin key; for a
 * signed-in operator it is ignored and the operator's name and id are stored.
 */
public record PolicyCreateRequest(
        @NotBlank(message = "yaml is required")
        @Size(max = PolicyParser.MAX_CODE_POINTS, message = "yaml must be at most " + PolicyParser.MAX_CODE_POINTS + " characters")
        String yaml,
        @Size(max = 500, message = "note must be at most 500 characters")
        String note,
        @Size(max = 100, message = "createdBy must be at most 100 characters")
        String createdBy) {
}
