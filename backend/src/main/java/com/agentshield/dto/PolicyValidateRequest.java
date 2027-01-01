package com.agentshield.dto;

import com.agentshield.policy.PolicyParser;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Body of POST /api/v1/policies/validate. Nothing is stored. Empty text is a validation error, not a bad request. */
public record PolicyValidateRequest(
        @NotNull(message = "yaml is required")
        @Size(max = PolicyParser.MAX_CODE_POINTS, message = "yaml must be at most " + PolicyParser.MAX_CODE_POINTS + " characters")
        String yaml) {
}
