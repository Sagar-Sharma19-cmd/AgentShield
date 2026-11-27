package com.agentshield.operator;

/** ACTIVE operators can sign in. DISABLED operators cannot, and an existing session ends on its next request. */
public enum OperatorStatus {
    ACTIVE,
    DISABLED
}
