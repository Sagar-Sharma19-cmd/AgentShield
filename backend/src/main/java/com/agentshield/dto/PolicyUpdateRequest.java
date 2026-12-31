package com.agentshield.dto;

import com.agentshield.policy.PolicyParser;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Body of PUT /api/v1/policies/{version}: replaces a DRAFT's YAML and note. */
public record PolicyUpdateRequest(
        @NotBlank(message = "yaml is required")
        @Size(max = PolicyParser.MAX_CODE_POINTS, message = "yaml must be at most " + PolicyParser.MAX_CODE_POINTS + " characters")
        String yaml,
        @Size(max = 500, message = "note must be at most 500 characters")
        String note) {
}
