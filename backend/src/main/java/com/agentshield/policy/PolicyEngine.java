package com.agentshield.policy;

import com.agentshield.dto.EvaluationRequest;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Deterministic runtime policy engine (P1: policies as code).
 *
 * The rules are data: an ordered YAML rule list with a required default (docs/policies.md), validated and compiled
 * by {@link PolicyParser} into an immutable {@link CompiledPolicy}. The engine holds the active snapshot in an
 * AtomicReference. {@link #evaluate} reads it once, so each request is decided by exactly one policy version from
 * start to end, and {@link #install} (activation, rollback) swaps it atomically without a restart.
 *
 * It starts with the bundled default policy (the original Java rules as YAML), so it is never without a policy;
 * {@link PolicyService} then installs the ACTIVE version from the database. Nothing ever installs "allow all".
 *
 * Content inspection is a separate gateway step before policy and is not part of the YAML.
 */
@Component
public class PolicyEngine {

    private final AtomicReference<CompiledPolicy> active;

    public PolicyEngine() {
        this(BundledPolicy.load());
    }

    public PolicyEngine(CompiledPolicy initial) {
        this.active = new AtomicReference<>(Objects.requireNonNull(initial, "initial policy"));
    }

    public PolicyEvaluationResult evaluate(EvaluationRequest request) {
        return active.get().evaluate(request);
    }

    /** The snapshot in force now. */
    public CompiledPolicy activePolicy() {
        return active.get();
    }

    /** Atomically replaces the snapshot. Requests already evaluating keep the one they read. */
    public void install(CompiledPolicy policy) {
        active.set(Objects.requireNonNull(policy, "policy"));
    }
}
