package com.agentshield.review;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.audit.AuditLog;
import com.agentshield.audit.AuditService;
import com.agentshield.dto.ApproveReviewRequest;
import com.agentshield.dto.RejectReviewRequest;
import com.agentshield.dto.ReviewDetailResponse;
import com.agentshield.dto.ReviewRequestResponse;
import com.agentshield.exception.FieldValidationException;
import com.agentshield.model.ReviewStatus;
import com.agentshield.operator.OperatorPrincipal;
import com.agentshield.security.Actors;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Administrative REST API for the Phase 3 human review workflow. Review requests are
 * created only by {@code GatewayService} when a gateway evaluation's final decision is
 * REVIEW; there is no endpoint to create one directly.
 */
@RestController
@RequestMapping("/api/v1/reviews")
public class ReviewRequestController {

    private final ReviewRequestService reviewRequestService;
    private final AdminAuditService adminAudit;
    private final AuditService auditService;

    @Autowired
    public ReviewRequestController(ReviewRequestService reviewRequestService, AdminAuditService adminAudit,
                                   AuditService auditService) {
        this.auditService = auditService;
        this.reviewRequestService = reviewRequestService;
        this.adminAudit = adminAudit;
    }

    /** The only response with the redacted content preview (V17). Any signed-in operator or the admin key. */
    @GetMapping("/{id}")
    public ResponseEntity<ReviewDetailResponse> getReview(@PathVariable UUID id) {
        ReviewRequest review = reviewRequestService.getReviewRequest(id);
        return ResponseEntity.ok(ReviewDetailResponse.from(review, reviewRequestService.now(), auditRow(review)));
    }

    @GetMapping
    public ResponseEntity<List<ReviewRequestResponse>> listReviews(@RequestParam ReviewStatus status) {
        Instant now = reviewRequestService.now();
        List<ReviewRequest> reviews = reviewRequestService.listByStatus(status);
        Map<UUID, AuditLog> audit = auditService.findByRequestIds(reviews.stream().map(ReviewRequest::getRequestId).toList());
        return ResponseEntity.ok(reviews.stream()
                .map(r -> ReviewRequestResponse.from(r, now, audit.get(r.getRequestId())))
                .toList());
    }

    @PostMapping("/{id}/start")
    public ResponseEntity<ReviewRequestResponse> startReview(@PathVariable UUID id) {
        return ResponseEntity.ok(toResponse(reviewRequestService.startReview(id)));
    }

    /**
     * Body: {reviewer, note (optional, max 1000)}. reviewer is required (1-100) with the admin key, and ignored for
     * an operator session, which records the operator's display name.
     */
    @PostMapping("/{id}/approve")
    public ResponseEntity<ReviewRequestResponse> approveReview(@PathVariable UUID id,
                                                               @Valid @RequestBody ApproveReviewRequest body) {
        String reviewer = reviewerFor(body.reviewer());
        ReviewRequest approved = reviewRequestService.approveReview(id, reviewer, body.note());
        adminAudit.record(AdminAction.REVIEW_APPROVED, id.toString(), "reviewer " + approved.getReviewer());
        return ResponseEntity.ok(toResponse(approved));
    }

    /** Body: {reviewer (as for approve), note (required, 1-1000)}. */
    @PostMapping("/{id}/reject")
    public ResponseEntity<ReviewRequestResponse> rejectReview(@PathVariable UUID id,
                                                              @Valid @RequestBody RejectReviewRequest body) {
        String reviewer = reviewerFor(body.reviewer());
        ReviewRequest rejected = reviewRequestService.rejectReview(id, reviewer, body.note());
        adminAudit.record(AdminAction.REVIEW_REJECTED, id.toString(), "reviewer " + rejected.getReviewer());
        return ResponseEntity.ok(toResponse(rejected));
    }

    /** The session operator's display name, or (admin key) the typed reviewer, which is then required. */
    private static String reviewerFor(String typed) {
        return Actors.currentOperator().map(OperatorPrincipal::displayName).orElseGet(() -> {
            if (typed == null || typed.isBlank()) {
                throw new FieldValidationException("reviewer", "reviewer is required");
            }
            return typed;
        });
    }

    private ReviewRequestResponse toResponse(ReviewRequest reviewRequest) {
        return ReviewRequestResponse.from(reviewRequest, reviewRequestService.now(), auditRow(reviewRequest));
    }

    /** The row with the separate scores. Shown to the reviewer only; it changes no decision. */
    private AuditLog auditRow(ReviewRequest review) {
        return auditService.findByRequestIds(List.of(review.getRequestId())).get(review.getRequestId());
    }
}
