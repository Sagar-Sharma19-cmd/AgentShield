package com.agentshield.policy;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * One activation or rollback (V15). {@code fromVersion} is null only for the seed activation. {@code activatedByOperatorId}
 * (V18) is null when the admin key was used and on rows written before V18.
 */
@Entity
@Table(name = "policy_activations")
public class PolicyActivation {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "from_version")
    private Integer fromVersion;

    @Column(name = "to_version", nullable = false)
    private int toVersion;

    @Column(name = "activated_by", nullable = false, length = 100)
    private String activatedBy;

    @Column(name = "activated_at", nullable = false, updatable = false)
    private Instant activatedAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private ActivationKind kind;

    @Column(name = "activated_by_operator_id", updatable = false)
    private UUID activatedByOperatorId;

    protected PolicyActivation() {
    }

    public PolicyActivation(Integer fromVersion, int toVersion, PolicyActor activatedBy, Instant activatedAt,
                            ActivationKind kind) {
        this.fromVersion = fromVersion;
        this.toVersion = toVersion;
        this.activatedBy = activatedBy.label();
        this.activatedByOperatorId = activatedBy.operatorId();
        this.activatedAt = activatedAt;
        this.kind = kind;
    }

    public UUID getId() {
        return id;
    }

    public Integer getFromVersion() {
        return fromVersion;
    }

    public int getToVersion() {
        return toVersion;
    }

    public String getActivatedBy() {
        return activatedBy;
    }

    public Instant getActivatedAt() {
        return activatedAt;
    }

    public UUID getActivatedByOperatorId() {
        return activatedByOperatorId;
    }

    public ActivationKind getKind() {
        return kind;
    }
}
