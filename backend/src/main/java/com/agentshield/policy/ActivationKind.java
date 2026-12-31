package com.agentshield.policy;

/** How a version became ACTIVE: an explicit activation, or a rollback to the previously active version. */
public enum ActivationKind {
    ACTIVATE,
    ROLLBACK
}
