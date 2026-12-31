package com.agentshield.dto;

import com.agentshield.model.ActionType;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * One sample request for POST /api/v1/policies/{version}/test. Same limits as a gateway request. The optional
 * {@code arguments} are only content-inspected (inspection is a separate step before policy); policies never see them.
 */
public record PolicyTestSample(
        @NotNull(message = "action is required")
        ActionType action,
        @NotBlank(message = "tool is required")
        @Size(max = EvaluationRequest.MAX_ID_LENGTH, message = "tool must be at most " + EvaluationRequest.MAX_ID_LENGTH + " characters")
        String tool,
        @NotBlank(message = "resource is required")
        @Size(max = EvaluationRequest.MAX_RESOURCE_LENGTH, message = "resource must be at most " + EvaluationRequest.MAX_RESOURCE_LENGTH + " characters")
        String resource,
        JsonNode arguments) {
}
