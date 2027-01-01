package com.agentshield.dto;

import com.agentshield.audit.AuditLog;
import com.agentshield.inspection.ArgumentPreview;
import com.agentshield.review.ReviewRequest;
import com.fasterxml.jackson.annotation.JsonUnwrapped;

import java.time.Instant;

/**
 * GET /api/v1/reviews/{id} only: every field of {@link ReviewRequestResponse} plus the redacted content preview (V17).
 * It is a separate type so the preview cannot reach the list, the start/approve/reject responses or the agent endpoints.
 *
 * @param argumentsPreview what will be sent, redacted and limited in size; null for a review created before V17
 */
public record ReviewDetailResponse(@JsonUnwrapped ReviewRequestResponse review, ArgumentPreview argumentsPreview) {

    public static ReviewDetailResponse from(ReviewRequest review, Instant now, AuditLog audit) {
        return new ReviewDetailResponse(ReviewRequestResponse.from(review, now, audit), review.getArgumentsPreview());
    }
}
