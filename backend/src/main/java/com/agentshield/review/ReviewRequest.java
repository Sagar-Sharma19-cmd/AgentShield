package com.agentshield.review;

import com.agentshield.inspection.ArgumentPreview;
import com.agentshield.inspection.Finding;
import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.EscalationSource;
import com.agentshield.model.ResourceSensitivity;
import com.agentshield.model.ReviewStatus;
import com.agentshield.model.RiskTier;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * JPA entity for the Phase 3 human review workflow: one row per gateway request whose
 * final (post-escalation) decision is REVIEW.
 *
 * {@code requestId} correlates this row with the {@code audit_logs}/{@code risk_assessments}
 * rows for the same gateway evaluation (unique — at most one review request per request).
 * {@code originalDecision} is the PolicyEngine decision before risk escalation (ALLOW or
 * REVIEW; never DENY, since a DENY never reaches the review workflow). {@code riskScore}/
 * {@code riskTier} are the Risk Engine's own assessment (not PolicyEngine's static score),
 * so a reviewer sees one internally-consistent risk signal rather than the PolicyEngine/
 * Risk-Engine score split exposed on {@code EvaluationResponse}.
 */
@Entity
@Table(name = "review_requests")
public class ReviewRequest {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "request_id", nullable = false, unique = true)
    private UUID requestId;

    @Column(name = "agent_id", nullable = false)
    private String agentId;

    @Column(name = "session_id", nullable = false)
    private String sessionId;

    @Column(nullable = false)
    private String tool;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private ActionType action;

    @Column(nullable = false, length = 1024)
    private String resource;

    @Enumerated(EnumType.STRING)
    @Column(name = "resource_sensitivity", nullable = false, length = 20)
    private ResourceSensitivity resourceSensitivity;

    @Column(name = "risk_score", nullable = false)
    private int riskScore;

    @Enumerated(EnumType.STRING)
    @Column(name = "risk_tier", nullable = false, length = 20)
    private RiskTier riskTier;

    @Enumerated(EnumType.STRING)
    @Column(name = "original_decision", nullable = false, length = 20)
    private DecisionType originalDecision;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ReviewStatus status;

    @Column(length = 1000)
    private String reason;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "reviewed_at")
    private Instant reviewedAt;

    /** Trajectory score (0-100); null when trajectory analysis did not run. Additive (V8). */
    @Column(name = "trajectory_score")
    private Integer trajectoryScore;

    /** Trajectory tier; null when trajectory analysis did not run. Additive (V8). */
    @Enumerated(EnumType.STRING)
    @Column(name = "trajectory_tier", length = 20)
    private RiskTier trajectoryTier;

    /** Human-readable trajectory reasons; null when trajectory analysis did not run. Additive (V8). */
    @Column(name = "trajectory_reason", length = 1000)
    private String trajectoryReason;

    /** Verified registered agent that made the request (V10). Only this agent may read or claim the review. */
    @Column(name = "registered_agent_id")
    private UUID registeredAgentId;

    /** Operator-supplied name of whoever approved or rejected the review (V10). Not an authenticated identity. */
    @Column(length = 100)
    private String reviewer;

    /** Reviewer's note: required on reject, optional on approve (V10). */
    @Column(name = "decision_note", length = 1000)
    private String decisionNote;

    /** When the owning agent claimed the approval; set exactly once (V10). */
    @Column(name = "consumed_at")
    private Instant consumedAt;

    /** After this instant the review can no longer be started, decided or claimed (V10). */
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    /**
     * Which signal sent the request to review, as recorded on the audit row (V11). NULL means not
     * recorded (a review created before V11 whose audit row has no escalated_by), not NONE.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "escalated_by", length = 20)
    private EscalationSource escalatedBy;

    /** Redacted content findings of the request (V13), never raw values. NULL when inspection did not run. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "inspection_findings")
    private List<Finding> inspectionFindings;

    /**
     * SHA-256 hex of the canonical JSON of the request's arguments (V13). The claim's decision token carries it,
     * so the agent must redeem with the same arguments. The arguments themselves are never stored.
     */
    @Column(name = "args_sha256", length = 64)
    private String argsSha256;

    /**
     * Redacted, size-limited preview of the arguments for the approver (V17). NULL on reviews created before V17.
     * Returned only by the review detail endpoint.
     */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "arguments_preview", updatable = false)
    private ArgumentPreview argumentsPreview;

    public ReviewRequest() {
    }

    public ReviewRequest(UUID id, UUID requestId, String agentId, String sessionId, String tool, ActionType action,
                          String resource, ResourceSensitivity resourceSensitivity, int riskScore, RiskTier riskTier,
                          DecisionType originalDecision, ReviewStatus status, String reason, Instant createdAt,
                          Instant updatedAt, Instant reviewedAt, Integer trajectoryScore, RiskTier trajectoryTier,
                          String trajectoryReason) {
        this.id = id;
        this.requestId = requestId;
        this.agentId = agentId;
        this.sessionId = sessionId;
        this.tool = tool;
        this.action = action;
        this.resource = resource;
        this.resourceSensitivity = resourceSensitivity;
        this.riskScore = riskScore;
        this.riskTier = riskTier;
        this.originalDecision = originalDecision;
        this.status = status;
        this.reason = reason;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
        this.reviewedAt = reviewedAt;
        this.trajectoryScore = trajectoryScore;
        this.trajectoryTier = trajectoryTier;
        this.trajectoryReason = trajectoryReason;
    }

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public UUID getRequestId() {
        return requestId;
    }

    public void setRequestId(UUID requestId) {
        this.requestId = requestId;
    }

    public String getAgentId() {
        return agentId;
    }

    public void setAgentId(String agentId) {
        this.agentId = agentId;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public String getTool() {
        return tool;
    }

    public void setTool(String tool) {
        this.tool = tool;
    }

    public ActionType getAction() {
        return action;
    }

    public void setAction(ActionType action) {
        this.action = action;
    }

    public String getResource() {
        return resource;
    }

    public void setResource(String resource) {
        this.resource = resource;
    }

    public ResourceSensitivity getResourceSensitivity() {
        return resourceSensitivity;
    }

    public void setResourceSensitivity(ResourceSensitivity resourceSensitivity) {
        this.resourceSensitivity = resourceSensitivity;
    }

    public int getRiskScore() {
        return riskScore;
    }

    public void setRiskScore(int riskScore) {
        this.riskScore = riskScore;
    }

    public RiskTier getRiskTier() {
        return riskTier;
    }

    public void setRiskTier(RiskTier riskTier) {
        this.riskTier = riskTier;
    }

    public DecisionType getOriginalDecision() {
        return originalDecision;
    }

    public void setOriginalDecision(DecisionType originalDecision) {
        this.originalDecision = originalDecision;
    }

    public ReviewStatus getStatus() {
        return status;
    }

    public void setStatus(ReviewStatus status) {
        this.status = status;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }

    public Instant getReviewedAt() {
        return reviewedAt;
    }

    public void setReviewedAt(Instant reviewedAt) {
        this.reviewedAt = reviewedAt;
    }

    public Integer getTrajectoryScore() {
        return trajectoryScore;
    }

    public void setTrajectoryScore(Integer trajectoryScore) {
        this.trajectoryScore = trajectoryScore;
    }

    public RiskTier getTrajectoryTier() {
        return trajectoryTier;
    }

    public void setTrajectoryTier(RiskTier trajectoryTier) {
        this.trajectoryTier = trajectoryTier;
    }

    public String getTrajectoryReason() {
        return trajectoryReason;
    }

    public void setTrajectoryReason(String trajectoryReason) {
        this.trajectoryReason = trajectoryReason;
    }

    public UUID getRegisteredAgentId() {
        return registeredAgentId;
    }

    public void setRegisteredAgentId(UUID registeredAgentId) {
        this.registeredAgentId = registeredAgentId;
    }

    public String getReviewer() {
        return reviewer;
    }

    public void setReviewer(String reviewer) {
        this.reviewer = reviewer;
    }

    public String getDecisionNote() {
        return decisionNote;
    }

    public void setDecisionNote(String decisionNote) {
        this.decisionNote = decisionNote;
    }

    public Instant getConsumedAt() {
        return consumedAt;
    }

    public void setConsumedAt(Instant consumedAt) {
        this.consumedAt = consumedAt;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public void setExpiresAt(Instant expiresAt) {
        this.expiresAt = expiresAt;
    }

    /** True when {@code now} is at or after expiresAt. */
    public boolean isExpiredAt(Instant now) {
        return expiresAt != null && !now.isBefore(expiresAt);
    }

    public EscalationSource getEscalatedBy() {
        return escalatedBy;
    }

    public void setEscalatedBy(EscalationSource escalatedBy) {
        this.escalatedBy = escalatedBy;
    }

    public List<Finding> getInspectionFindings() {
        return inspectionFindings;
    }

    public void setInspectionFindings(List<Finding> inspectionFindings) {
        this.inspectionFindings = inspectionFindings;
    }

    public String getArgsSha256() {
        return argsSha256;
    }

    public void setArgsSha256(String argsSha256) {
        this.argsSha256 = argsSha256;
    }

    public ArgumentPreview getArgumentsPreview() {
        return argumentsPreview;
    }

    public void setArgumentsPreview(ArgumentPreview argumentsPreview) {
        this.argumentsPreview = argumentsPreview;
    }

    public static Builder builder() {
        return new Builder();
    }

    public static class Builder {
        private UUID id;
        private UUID requestId;
        private String agentId;
        private String sessionId;
        private String tool;
        private ActionType action;
        private String resource;
        private ResourceSensitivity resourceSensitivity;
        private int riskScore;
        private RiskTier riskTier;
        private DecisionType originalDecision;
        private ReviewStatus status;
        private String reason;
        private Instant createdAt;
        private Instant updatedAt;
        private Instant reviewedAt;
        private Integer trajectoryScore;
        private RiskTier trajectoryTier;
        private String trajectoryReason;
        private UUID registeredAgentId;
        private EscalationSource escalatedBy;
        private List<Finding> inspectionFindings;
        private String argsSha256;
        private ArgumentPreview argumentsPreview;
        private Instant expiresAt;

        public Builder id(UUID id) {
            this.id = id;
            return this;
        }

        public Builder requestId(UUID requestId) {
            this.requestId = requestId;
            return this;
        }

        public Builder agentId(String agentId) {
            this.agentId = agentId;
            return this;
        }

        public Builder sessionId(String sessionId) {
            this.sessionId = sessionId;
            return this;
        }

        public Builder tool(String tool) {
            this.tool = tool;
            return this;
        }

        public Builder action(ActionType action) {
            this.action = action;
            return this;
        }

        public Builder resource(String resource) {
            this.resource = resource;
            return this;
        }

        public Builder resourceSensitivity(ResourceSensitivity resourceSensitivity) {
            this.resourceSensitivity = resourceSensitivity;
            return this;
        }

        public Builder riskScore(int riskScore) {
            this.riskScore = riskScore;
            return this;
        }

        public Builder riskTier(RiskTier riskTier) {
            this.riskTier = riskTier;
            return this;
        }

        public Builder originalDecision(DecisionType originalDecision) {
            this.originalDecision = originalDecision;
            return this;
        }

        public Builder status(ReviewStatus status) {
            this.status = status;
            return this;
        }

        public Builder reason(String reason) {
            this.reason = reason;
            return this;
        }

        public Builder createdAt(Instant createdAt) {
            this.createdAt = createdAt;
            return this;
        }

        public Builder updatedAt(Instant updatedAt) {
            this.updatedAt = updatedAt;
            return this;
        }

        public Builder reviewedAt(Instant reviewedAt) {
            this.reviewedAt = reviewedAt;
            return this;
        }

        public Builder trajectoryScore(Integer trajectoryScore) {
            this.trajectoryScore = trajectoryScore;
            return this;
        }

        public Builder trajectoryTier(RiskTier trajectoryTier) {
            this.trajectoryTier = trajectoryTier;
            return this;
        }

        public Builder trajectoryReason(String trajectoryReason) {
            this.trajectoryReason = trajectoryReason;
            return this;
        }

        public Builder registeredAgentId(UUID registeredAgentId) {
            this.registeredAgentId = registeredAgentId;
            return this;
        }

        public Builder escalatedBy(EscalationSource escalatedBy) {
            this.escalatedBy = escalatedBy;
            return this;
        }

        public Builder inspectionFindings(List<Finding> inspectionFindings) {
            this.inspectionFindings = inspectionFindings;
            return this;
        }

        public Builder argsSha256(String argsSha256) {
            this.argsSha256 = argsSha256;
            return this;
        }

        public Builder argumentsPreview(ArgumentPreview argumentsPreview) {
            this.argumentsPreview = argumentsPreview;
            return this;
        }

        public Builder expiresAt(Instant expiresAt) {
            this.expiresAt = expiresAt;
            return this;
        }

        public ReviewRequest build() {
            ReviewRequest built = new ReviewRequest(id, requestId, agentId, sessionId, tool, action, resource,
                    resourceSensitivity, riskScore, riskTier, originalDecision, status, reason, createdAt, updatedAt,
                    reviewedAt, trajectoryScore, trajectoryTier, trajectoryReason);
            built.setRegisteredAgentId(registeredAgentId);
            built.setExpiresAt(expiresAt);
            built.setEscalatedBy(escalatedBy);
            built.setInspectionFindings(inspectionFindings);
            built.setArgsSha256(argsSha256);
            built.setArgumentsPreview(argumentsPreview);
            return built;
        }
    }
}
