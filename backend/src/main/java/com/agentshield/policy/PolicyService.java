package com.agentshield.policy;

import com.agentshield.dto.PolicyActivationResponse;
import com.agentshield.dto.PolicyTestResponse;
import com.agentshield.dto.PolicyTestSample;
import com.agentshield.dto.PolicyVersionResponse;
import com.agentshield.exception.ConflictException;
import com.agentshield.exception.ResourceNotFoundException;
import com.agentshield.inspection.ArgumentLimits;
import com.agentshield.inspection.ContentInspector;
import com.agentshield.inspection.InspectionResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Manages policy versions (P1): startup load, drafts, dry-run tests, activation and rollback. See docs/policies.md.
 *
 * Write operations (create, edit, activate, rollback) are serialised by one lock in this instance, and each runs in
 * its own transaction that commits BEFORE the lock is released. The compiled snapshot is installed in the
 * {@link PolicyEngine} only after that commit, so a failed or rolled-back transaction never changes what is
 * enforced. Exactly one ACTIVE version is enforced here (H2 has no partial index) and, on PostgreSQL, also by a
 * partial unique index (V15).
 *
 * Limitation: the snapshot lives in this JVM. With several backend instances, the others keep their snapshot until
 * they restart (they then load the ACTIVE version from the database).
 */
@Service
public class PolicyService implements SmartInitializingSingleton {

    private static final Logger log = LoggerFactory.getLogger(PolicyService.class);
    static final String DEFAULT_CREATED_BY = "admin";
    public static final int MAX_TEST_SAMPLES = 50;

    private final PolicyVersionRepository versions;
    private final PolicyActivationRepository activations;
    private final PolicyEngine engine;
    private final ContentInspector contentInspector;
    private final ArgumentLimits argumentLimits;
    private final TransactionTemplate transactions;
    private final Clock clock;
    private final ReentrantLock writeLock = new ReentrantLock();

    public PolicyService(PolicyVersionRepository versions, PolicyActivationRepository activations, PolicyEngine engine,
                         ContentInspector contentInspector, ArgumentLimits argumentLimits,
                         PlatformTransactionManager transactionManager, Clock clock) {
        this.versions = versions;
        this.activations = activations;
        this.engine = engine;
        this.contentInspector = contentInspector;
        this.argumentLimits = argumentLimits;
        this.transactions = new TransactionTemplate(transactionManager);
        this.clock = clock;
    }

    // ------------------------------------------------------------------ startup

    /** Runs once all beans exist and before the web server accepts requests. */
    @Override
    public void afterSingletonsInstantiated() {
        loadActivePolicy();
    }

    /**
     * Installs the ACTIVE version from the database. If there is none, more than one, its hash does not match its
     * text, it does not parse, or it breaks an invariant, logs an ERROR and installs the bundled default instead
     * (fail safe: the gateway never runs without a policy, and never falls back to "allow all").
     */
    public void loadActivePolicy() {
        CompiledPolicy loaded;
        try {
            loaded = readActiveFromDatabase();
        } catch (PolicyValidationException e) {
            log.error("The ACTIVE policy version is not valid ({}). Using the bundled default policy (version {}).",
                    e.errors(), BundledPolicy.VERSION);
            loaded = null;
        } catch (RuntimeException e) {
            log.error("The ACTIVE policy version could not be loaded ({}). Using the bundled default policy (version {}).",
                    e.toString(), BundledPolicy.VERSION);
            loaded = null;
        }
        if (loaded == null) {
            loaded = BundledPolicy.load();
        } else {
            log.info("Policy version {} is in force ({} rules, sha256 {}).", loaded.version(), loaded.rules().size(),
                    loaded.sha256());
        }
        engine.install(loaded);
    }

    /** The compiled ACTIVE version, or null (after logging an ERROR) when it cannot be used. */
    private CompiledPolicy readActiveFromDatabase() {
        List<PolicyVersion> active = versions.findByStatus(PolicyStatus.ACTIVE);
        if (active.size() != 1) {
            log.error("Expected exactly one ACTIVE policy version, found {}. Using the bundled default policy (version {}).",
                    active.size(), BundledPolicy.VERSION);
            return null;
        }
        PolicyVersion version = active.get(0);
        if (!PolicyParser.sha256(version.getYaml()).equals(version.getSha256())) {
            log.error("Policy version {} does not match its stored sha256. Using the bundled default policy (version {}).",
                    version.getVersion(), BundledPolicy.VERSION);
            return null;
        }
        CompiledPolicy compiled = PolicyParser.parse(version.getYaml(), version.getVersion());
        List<PolicyInvariants.Result> invariants = PolicyInvariants.check(compiled);
        if (!PolicyInvariants.allPassed(invariants)) {
            log.error("Policy version {} breaks an invariant ({}). Using the bundled default policy (version {}).",
                    version.getVersion(), invariants.stream().filter(r -> !r.passed()).map(PolicyInvariants.Result::id)
                            .toList(), BundledPolicy.VERSION);
            return null;
        }
        return compiled;
    }

    // ------------------------------------------------------------------ reads

    public List<PolicyVersionResponse> list() {
        CompiledPolicy inForce = engine.activePolicy();
        return versions.findAllByOrderByVersionDesc().stream()
                .map(v -> PolicyVersionResponse.summary(v, isInForce(v, inForce)))
                .toList();
    }

    public PolicyVersionResponse get(int version) {
        PolicyVersion found = find(version);
        return PolicyVersionResponse.full(found, isInForce(found, engine.activePolicy()));
    }

    /**
     * The policy the gateway enforces right now: the ACTIVE version, or, when startup had to fall back, the bundled
     * default as version 0 (status ACTIVE, created by "bundled").
     */
    public PolicyVersionResponse inForce() {
        CompiledPolicy inForce = engine.activePolicy();
        if (inForce.version() == BundledPolicy.VERSION) {
            return new PolicyVersionResponse(BundledPolicy.VERSION, PolicyStatus.ACTIVE, inForce.sha256(),
                    "Bundled fail-safe default: the database had no valid ACTIVE policy at startup.", "bundled",
                    null, null, null, true, BundledPolicy.yaml());
        }
        PolicyVersion version = find(inForce.version());
        return PolicyVersionResponse.full(version, isInForce(version, inForce));
    }

    // ------------------------------------------------------------------ drafts

    public PolicyVersionResponse createDraft(String yaml, String note, String createdBy) {
        PolicyParser.parse(yaml, 1); // validation only: 422 with every error before anything is stored
        String label = createdBy == null || createdBy.isBlank() ? DEFAULT_CREATED_BY : label(createdBy);
        return locked(() -> transactions.execute(status -> {
            int next = versions.maxVersion() + 1;
            PolicyVersion draft = versions.save(new PolicyVersion(next, yaml, PolicyParser.sha256(yaml),
                    blankToNull(note), label, clock.instant()));
            return PolicyVersionResponse.full(draft, false);
        }));
    }

    public PolicyVersionResponse updateDraft(int version, String yaml, String note) {
        PolicyParser.parse(yaml, version);
        return locked(() -> transactions.execute(status -> {
            PolicyVersion draft = versions.lockByVersion(version).orElseThrow(() -> notFound(version));
            if (draft.getStatus() != PolicyStatus.DRAFT) {
                throw new ConflictException("Policy version " + version + " is " + draft.getStatus()
                        + " and cannot be edited. Only a DRAFT can be changed; create a new version instead.");
            }
            draft.editDraft(yaml, PolicyParser.sha256(yaml), blankToNull(note), clock.instant());
            return PolicyVersionResponse.full(versions.save(draft), false);
        }));
    }

    // ------------------------------------------------------------------ dry run

    /**
     * Evaluates each sample against {@code version} and against the policy in force, and runs the invariants.
     * Pure: nothing is persisted, no review is created and no token is issued.
     */
    public PolicyTestResponse test(int version, List<PolicyTestSample> samples) {
        CompiledPolicy candidate = PolicyParser.parse(find(version).getYaml(), version);
        CompiledPolicy inForce = engine.activePolicy();
        List<PolicyTestResponse.Result> results = new ArrayList<>();
        for (int i = 0; i < samples.size(); i++) {
            PolicyTestSample sample = samples.get(i);
            PolicyEvaluationResult proposed = candidate.evaluate(sample.action(), sample.tool(), sample.resource());
            PolicyEvaluationResult current = inForce.evaluate(sample.action(), sample.tool(), sample.resource());
            InspectionResult inspection = contentInspector.inspect(argumentLimits.prepare(sample.arguments()),
                    sample.resource());
            results.add(new PolicyTestResponse.Result(i, sample.action(), sample.tool(),
                    proposed.getDecision(), proposed.getRuleId(), proposed.getRiskScore(),
                    proposed.getResourceSensitivity(), proposed.getReason(),
                    current.getDecision(), current.getRuleId(), current.getRiskScore(),
                    sameOutcome(proposed, current) ? "SAME" : "CHANGED",
                    inspection.verdict(), inspection.inspected() ? inspection.findings() : null));
        }
        List<PolicyInvariants.Result> invariants = PolicyInvariants.check(candidate);
        return new PolicyTestResponse(version, inForce.version(), results, PolicyInvariants.allPassed(invariants),
                invariants);
    }

    // ------------------------------------------------------------------ activation

    /** Makes {@code version} (DRAFT or ARCHIVED) the ACTIVE one. Refused (422) if it breaks an invariant. */
    public PolicyActivationResponse activate(int version, String activatedBy) {
        return switchActive(() -> version, activatedBy, ActivationKind.ACTIVATE);
    }

    /**
     * Re-activates the version that was ACTIVE before the current one (the from_version of the activation that made
     * the current version ACTIVE). Rolling back twice therefore returns to where you started. Refused (409) when
     * there is no previous version, and (422) if that version breaks an invariant.
     */
    public PolicyActivationResponse rollback(String activatedBy) {
        return switchActive(() -> {
            PolicyVersion current = currentActive();
            PolicyActivation latest = activations.findFirstByToVersionOrderByActivatedAtDesc(current.getVersion())
                    .orElse(null);
            if (latest == null || latest.getFromVersion() == null) {
                throw new ConflictException("Policy version " + current.getVersion()
                        + " has no previous version to roll back to.");
            }
            return latest.getFromVersion();
        }, activatedBy, ActivationKind.ROLLBACK);
    }

    private interface TargetVersion {
        int resolve();
    }

    private PolicyActivationResponse switchActive(TargetVersion target, String activatedBy, ActivationKind kind) {
        String label = label(activatedBy);
        return locked(() -> {
            Activation done = transactions.execute(status -> {
                int version = target.resolve();
                PolicyVersion next = versions.lockByVersion(version).orElseThrow(() -> notFound(version));
                if (next.getStatus() == PolicyStatus.ACTIVE) {
                    throw new ConflictException("Policy version " + version + " is already ACTIVE.");
                }
                CompiledPolicy compiled = PolicyParser.parse(next.getYaml(), version);
                List<PolicyInvariants.Result> invariants = PolicyInvariants.check(compiled);
                if (!PolicyInvariants.allPassed(invariants)) {
                    throw new PolicyInvariantViolationException(version, invariants);
                }

                Instant now = clock.instant();
                Integer previous = null;
                // Archive first and flush, so the one-ACTIVE index never sees two ACTIVE rows mid-transaction.
                for (PolicyVersion active : versions.findByStatus(PolicyStatus.ACTIVE)) {
                    previous = active.getVersion();
                    active.archive(now);
                    versions.saveAndFlush(active);
                }
                next.activate(now);
                versions.saveAndFlush(next);
                if (versions.findByStatus(PolicyStatus.ACTIVE).size() != 1) {
                    throw new IllegalStateException("Activation would leave more than one ACTIVE policy version.");
                }
                activations.save(new PolicyActivation(previous, version, label, now, kind));
                return new Activation(compiled, new PolicyActivationResponse(version, previous, kind, label, now,
                        invariants));
            });
            Objects.requireNonNull(done, "activation");
            // Committed: only now does the gateway switch, atomically, to the new snapshot.
            engine.install(done.compiled());
            log.info("Policy version {} is now ACTIVE ({} by '{}', previous {}).", done.response().version(), kind,
                    label, done.response().previousVersion());
            return done.response();
        });
    }

    private record Activation(CompiledPolicy compiled, PolicyActivationResponse response) {
    }

    // ------------------------------------------------------------------ helpers

    private PolicyVersion currentActive() {
        List<PolicyVersion> active = versions.findByStatus(PolicyStatus.ACTIVE);
        if (active.size() != 1) {
            throw new ConflictException("Expected exactly one ACTIVE policy version, found " + active.size() + ".");
        }
        return active.get(0);
    }

    private PolicyVersion find(int version) {
        return versions.findByVersion(version).orElseThrow(() -> notFound(version));
    }

    private static ResourceNotFoundException notFound(int version) {
        return new ResourceNotFoundException("Policy version " + version + " not found");
    }

    private static boolean isInForce(PolicyVersion version, CompiledPolicy inForce) {
        return version.getVersion() == inForce.version() && version.getSha256().equals(inForce.sha256());
    }

    private static boolean sameOutcome(PolicyEvaluationResult a, PolicyEvaluationResult b) {
        return a.getDecision() == b.getDecision() && a.getRiskScore() == b.getRiskScore()
                && a.getResourceSensitivity() == b.getResourceSensitivity()
                && Objects.equals(a.getReason(), b.getReason());
    }

    /** Operator labels are logged: control characters (CR, LF, ...) are replaced so they cannot forge log lines. */
    private static String label(String value) {
        return value.replaceAll("\\p{Cntrl}", " ").strip();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private <T> T locked(java.util.function.Supplier<T> action) {
        writeLock.lock();
        try {
            return action.get();
        } finally {
            writeLock.unlock();
        }
    }
}
