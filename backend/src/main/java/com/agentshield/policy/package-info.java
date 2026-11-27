/**
 * Security policy (P1: policies as code). The rules are versioned YAML stored in {@code policy_versions}; see
 * docs/policies.md. {@link com.agentshield.policy.PolicyParser} validates and compiles a document,
 * {@link com.agentshield.policy.PolicyEngine} holds the active compiled snapshot,
 * {@link com.agentshield.policy.PolicyInvariants} lists the guard rails activation enforces, and
 * {@link com.agentshield.policy.PolicyService} / {@link com.agentshield.policy.PolicyController} manage drafts,
 * dry-run tests, activation and rollback.
 */
package com.agentshield.policy;
