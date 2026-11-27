package com.agentshield.operator;

/**
 * What a signed-in operator may do (Phase L1). Enforced by {@code SecurityConfig}, never by the UI alone.
 *
 * VIEWER   : every GET on the console API (agents, tools, grants, reviews, audit, policies).
 * REVIEWER : VIEWER, plus start, approve and reject reviews.
 * ADMIN    : everything, including agents, tools, grants, policies, operators and the admin audit log.
 *
 * The break-glass admin API key ({@code X-Admin-API-Key}) is equivalent to ADMIN.
 */
public enum OperatorRole {
    ADMIN,
    REVIEWER,
    VIEWER;

    /** The Spring Security authority for this role, e.g. {@code ROLE_REVIEWER}. */
    public String authority() {
        return "ROLE_" + name();
    }
}
