package com.agentshield.dto;

import jakarta.validation.constraints.Size;

/**
 * Body of POST /api/v1/reviews/{id}/approve. The note is optional.
 *
 * reviewer: with a signed-in operator session it is IGNORED, and the operator's display name is recorded instead
 * (Phase L1). With the break-glass admin key it is required (1-100 characters, checked in ReviewRequestController)
 * and is a typed label, not an authenticated identity.
 */
public record ApproveReviewRequest(
        @Size(max = 100, message = "reviewer must be at most 100 characters")
        String reviewer,

        @Size(max = 1000, message = "note must be at most 1000 characters")
        String note
) {
}
