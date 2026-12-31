package com.agentshield.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Body of POST /api/v1/reviews/{id}/reject. A note explaining the rejection is required, so the agent (and the
 * audit trail) learns why. The reviewer follows the same rule as {@link ApproveReviewRequest}.
 */
public record RejectReviewRequest(
        // Ignored for an operator session (the session's display name is recorded); required with the admin key.
        @Size(max = 100, message = "reviewer must be at most 100 characters")
        String reviewer,

        @NotBlank(message = "note is required when rejecting")
        @Size(max = 1000, message = "note must be at most 1000 characters")
        String note
) {
}
