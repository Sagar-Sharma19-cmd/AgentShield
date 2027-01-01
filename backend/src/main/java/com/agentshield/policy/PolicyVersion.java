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
 * One stored policy version (V15). The YAML text is kept exactly as submitted; sha256 is its hash.
 * {@code createdBy} and {@code lastEditedBy} are names. The operator ids (V18) say which account it was; they are null for
 * the shared admin key, where the name is only a typed label, and on versions written before V18.
 */
@Entity
@Table(name = "policy_versions")
public class PolicyVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, unique = true)
    private int version;

    @Column(nullable = false, length = 65536)
    private String yaml;

    @Column(nullable = false, length = 64)
    private String sha256;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private PolicyStatus status;

    @Column(length = 500)
    private String note;

    @Column(name = "created_by", nullable = false, length = 100)
    private String createdBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "activated_at")
    private Instant activatedAt;

    @Column(name = "created_by_operator_id", updatable = false)
    private UUID createdByOperatorId;

    /** Null until the draft is edited after its creation. */
    @Column(name = "last_edited_by", length = 100)
    private String lastEditedBy;

    @Column(name = "last_edited_by_operator_id")
    private UUID lastEditedByOperatorId;

    @Column(name = "last_edited_at")
    private Instant lastEditedAt;

    protected PolicyVersion() {
    }

    public PolicyVersion(int version, String yaml, String sha256, String note, PolicyActor createdBy, Instant now) {
        this.version = version;
        this.yaml = yaml;
        this.sha256 = sha256;
        this.status = PolicyStatus.DRAFT;
        this.note = note;
        this.createdBy = createdBy.label();
        this.createdByOperatorId = createdBy.operatorId();
        this.createdAt = now;
        this.updatedAt = now;
    }

    void editDraft(String newYaml, String newSha256, String newNote, PolicyActor editor, Instant now) {
        this.yaml = newYaml;
        this.sha256 = newSha256;
        this.note = newNote;
        this.lastEditedBy = editor.label();
        this.lastEditedByOperatorId = editor.operatorId();
        this.lastEditedAt = now;
        this.updatedAt = now;
    }

    void activate(Instant now) {
        this.status = PolicyStatus.ACTIVE;
        this.activatedAt = now;
        this.updatedAt = now;
    }

    void archive(Instant now) {
        this.status = PolicyStatus.ARCHIVED;
        this.updatedAt = now;
    }

    public UUID getId() {
        return id;
    }

    public int getVersion() {
        return version;
    }

    public String getYaml() {
        return yaml;
    }

    public String getSha256() {
        return sha256;
    }

    public PolicyStatus getStatus() {
        return status;
    }

    public String getNote() {
        return note;
    }

    public String getCreatedBy() {
        return createdBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getActivatedAt() {
        return activatedAt;
    }

    public UUID getCreatedByOperatorId() {
        return createdByOperatorId;
    }

    public String getLastEditedBy() {
        return lastEditedBy;
    }

    public UUID getLastEditedByOperatorId() {
        return lastEditedByOperatorId;
    }

    public Instant getLastEditedAt() {
        return lastEditedAt;
    }
}
