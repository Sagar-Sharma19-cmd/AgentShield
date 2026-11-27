package com.agentshield.policy;

/** Lifecycle of a policy version: DRAFT (editable) -> ACTIVE (exactly one) -> ARCHIVED. ACTIVE/ARCHIVED are immutable. */
public enum PolicyStatus {
    DRAFT,
    ACTIVE,
    ARCHIVED
}
