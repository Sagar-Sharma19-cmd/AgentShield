-- ============================================================
-- V15: Policies as code (Phase P1)
--
-- The policy rules move from Java if-statements into versioned YAML (format: docs/policies.md).
--
-- policy_versions   : one row per policy version. version is a unique, increasing integer assigned by the
--                     service. yaml is the document as submitted, sha256 its SHA-256 (hex, UTF-8), checked again
--                     when the ACTIVE version is loaded at startup. status: DRAFT (editable), ACTIVE (exactly one,
--                     immutable) or ARCHIVED (immutable; can be re-activated). created_by / note are free-text
--                     labels typed by the operator, not authenticated identities (one shared admin key).
-- policy_activations: one row per activation or rollback (kind ACTIVATE | ROLLBACK). from_version is the version
--                     that was ACTIVE before (NULL for the seed), to_version the one made ACTIVE.
-- audit_logs        : policy_version and policy_rule_id record which version and rule decided each evaluation.
--                     Both NULL when the policy did not decide (authorization or content-inspection denial, output
--                     inspection, approval claim) and on rows written before V15. Version 0 means the bundled
--                     fail-safe default (used only when the database had no valid ACTIVE policy).
--
-- Exactly one ACTIVE version: the statement after the policy_versions table is the Flyway placeholder
-- one_active_policy_index. On PostgreSQL
-- (application.properties) it is a partial unique index on status WHERE status = 'ACTIVE'. H2 (tests) has no
-- partial indexes, so there it is a plain index and PolicyService enforces the rule (it also does on PostgreSQL).
--
-- Seed: version 1 is the original Java PolicyEngine rule set, byte-for-byte the bundled
-- src/main/resources/policies/default-policy.yaml (PolicyMigrationTest checks the text and the hash).
-- Additive only. Portable SQL for PostgreSQL and H2, like V1-V14.
-- ============================================================

CREATE TABLE policy_versions (
    id           UUID                        NOT NULL,
    version      INTEGER                     NOT NULL,
    yaml         VARCHAR(65536)              NOT NULL,
    sha256       VARCHAR(64)                 NOT NULL,
    status       VARCHAR(10)                 NOT NULL,
    note         VARCHAR(500),
    created_by   VARCHAR(100)                NOT NULL,
    created_at   TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    updated_at   TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    activated_at TIMESTAMP(6) WITH TIME ZONE,
    CONSTRAINT policy_versions_pkey PRIMARY KEY (id),
    CONSTRAINT policy_versions_version_key UNIQUE (version),
    CONSTRAINT policy_versions_version_check CHECK (version >= 1),
    CONSTRAINT policy_versions_status_check CHECK (status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
    CONSTRAINT policy_versions_activated_check CHECK (status = 'DRAFT' OR activated_at IS NOT NULL)
);

${one_active_policy_index};

CREATE TABLE policy_activations (
    id           UUID                        NOT NULL,
    from_version INTEGER,
    to_version   INTEGER                     NOT NULL,
    activated_by VARCHAR(100)                NOT NULL,
    activated_at TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    kind         VARCHAR(10)                 NOT NULL,
    CONSTRAINT policy_activations_pkey PRIMARY KEY (id),
    CONSTRAINT policy_activations_from_fkey FOREIGN KEY (from_version) REFERENCES policy_versions (version),
    CONSTRAINT policy_activations_to_fkey FOREIGN KEY (to_version) REFERENCES policy_versions (version),
    CONSTRAINT policy_activations_kind_check CHECK (kind IN ('ACTIVATE', 'ROLLBACK'))
);

CREATE INDEX idx_policy_activations_activated_at ON policy_activations (activated_at);

ALTER TABLE audit_logs ADD COLUMN policy_version INTEGER;
ALTER TABLE audit_logs ADD COLUMN policy_rule_id VARCHAR(64);
-- The version and the rule are recorded together or not at all.
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_policy_together_check CHECK (
    (policy_version IS NULL AND policy_rule_id IS NULL)
    OR (policy_version IS NOT NULL AND policy_rule_id IS NOT NULL));
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_policy_version_check CHECK (policy_version IS NULL
    OR policy_version >= 0);

INSERT INTO policy_versions (id, version, yaml, sha256, status, note, created_by, created_at, updated_at, activated_at)
VALUES ('00000000-0000-4000-8000-000000000015', 1, '# AgentShield default policy (policy version 1).
#
# This is the Java PolicyEngine rule set as it was before policies became data (P1), written as YAML.
# Rules are checked in order and the first match wins. A request that matches no rule gets the default.
# Resource patterns are matched against the lower-cased resource (Locale.ROOT); patterns are lower-cased too.
# Format, invariants and API: docs/policies.md.
#
# This file is also the fail-safe fallback: it is used when the database has no valid ACTIVE policy.
description: Default AgentShield policy (the original Java PolicyEngine rules).

rules:
  - id: deny-secret-resources
    description: Credentials and secrets (.env files, keys, certificates, secret/credential/password paths).
    match:
      resource:
        endsWith: [".env", ".pem", ".key"]
        contains: [".env.", "secret", "secrets", "credential", "credentials", "password", "private-key"]
    decision: DENY
    riskScore: 90
    resourceSensitivity: CRITICAL
    reason: Access to credential or secret resource is denied by policy.

  - id: deny-production-delete
    description: DELETE on a production resource.
    match:
      actions: [DELETE]
      resource:
        contains: ["prod", "production"]
    decision: DENY
    riskScore: 95
    resourceSensitivity: CRITICAL
    reason: Destructive DELETE action on production resource is denied by policy.

  - id: review-delete
    description: DELETE on any other resource.
    match:
      actions: [DELETE]
    decision: REVIEW
    riskScore: 60
    resourceSensitivity: SENSITIVE
    reason: DELETE action on non-production resource requires human review.

  - id: review-admin-execute
    description: EXECUTE on an administrative or protected resource.
    match:
      actions: [EXECUTE]
      resource:
        contains: ["admin", "protected"]
    decision: REVIEW
    riskScore: 75
    resourceSensitivity: SENSITIVE
    reason: EXECUTE action on administrative or protected resource requires human review.

  - id: review-execute
    description: EXECUTE on any other resource.
    match:
      actions: [EXECUTE]
    decision: REVIEW
    riskScore: 60
    resourceSensitivity: SENSITIVE
    reason: Execution action requires human review before proceeding.

  - id: review-sensitive-external-request
    description: Outbound request that involves a production, admin or protected resource.
    match:
      actions: [EXTERNAL_REQUEST]
      resource:
        contains: ["prod", "production", "admin", "protected"]
    decision: REVIEW
    riskScore: 75
    resourceSensitivity: SENSITIVE
    reason: Outbound external request involving sensitive resource requires human review.

  - id: review-external-request
    description: Any other outbound request.
    match:
      actions: [EXTERNAL_REQUEST]
    decision: REVIEW
    riskScore: 60
    resourceSensitivity: SENSITIVE
    reason: Outbound external API call requires human review.

  - id: allow-public-read
    description: READ of a public resource (public*, README, docs).
    match:
      actions: [READ]
      resource:
        startsWith: ["public"]
        contains: ["readme", "docs"]
    decision: ALLOW
    riskScore: 10
    resourceSensitivity: PUBLIC
    reason: Action is within permitted policy bounds.

  - id: allow-read
    description: READ of any other resource.
    match:
      actions: [READ]
    decision: ALLOW
    riskScore: 10
    resourceSensitivity: INTERNAL
    reason: Action is within permitted policy bounds.

  - id: allow-public-write
    description: WRITE to a public resource (public*, README, docs).
    match:
      actions: [WRITE]
      resource:
        startsWith: ["public"]
        contains: ["readme", "docs"]
    decision: ALLOW
    riskScore: 20
    resourceSensitivity: PUBLIC
    reason: Action is within permitted policy bounds.

  - id: allow-write
    description: WRITE to any other resource.
    match:
      actions: [WRITE]
    decision: ALLOW
    riskScore: 20
    resourceSensitivity: INTERNAL
    reason: Action is within permitted policy bounds.

default:
  decision: DENY
  riskScore: 85
  resourceSensitivity: SENSITIVE
  reason: Action not explicitly permitted by security policy.
', 'd19e67d5dd696690951b637eef5ef9621a05baebb05570df8c90758d7845d676', 'ACTIVE',
        'Seed: the original Java PolicyEngine rules as YAML.', 'system',
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO policy_activations (id, from_version, to_version, activated_by, activated_at, kind)
VALUES ('00000000-0000-4000-8000-000000000016', NULL, 1, 'system', CURRENT_TIMESTAMP, 'ACTIVATE');
