package com.agentshield.policy;

import com.agentshield.dto.PolicyActivationEntry;
import com.agentshield.dto.PolicyActivationResponse;
import com.agentshield.dto.PolicyStateResponse;
import com.agentshield.dto.PolicyTestResponse;
import com.agentshield.dto.PolicyTestSample;
import com.agentshield.dto.PolicyValidateResponse;
import com.agentshield.dto.PolicyVersionResponse;
import com.agentshield.exception.ConflictException;
import com.agentshield.exception.ForbiddenException;
import com.agentshield.exception.ResourceNotFoundException;
import com.agentshield.inspection.ArgumentLimits;
import com.agentshield.inspection.ContentInspector;
import com.agentshield.inspection.InspectionResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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
 * Nobody overwrites a change they have not seen: editing, activating and rolling back take what the caller saw (sha256,
 * version in force, rollback target) and answer 409 when it no longer holds. The checks run under the same lock and
 * row lock as the write. A null expectation is not checked; the controller requires them for signed-in operators.
 *
 * Limitation: the snapshot lives in this JVM. With several backend instances, the others keep their snapshot until
 * they restart (they then load the ACTIVE version from the database).
 */
@Service
public class PolicyService implements SmartInitializingSingleton {

    private static final Logger log = LoggerFactory.getLogger(PolicyService.class);
    public static final int MAX_TEST_SAMPLES = 50;
    public static final int MAX_HISTORY = 200;

    private final PolicyVersionRepository versions;
    private final PolicyActivationRepository activations;
    private final PolicyEngine engine;
    private final ContentInspector contentInspector;
    private final ArgumentLimits argumentLimits;
    private final PolicyFourEyes fourEyes;
    private final TransactionTemplate transactions;
    private final Clock clock;
    private final ReentrantLock writeLock = new ReentrantLock();

    public PolicyService(PolicyVersionRepository versions, PolicyActivationRepository activations, PolicyEngine engine,
                         ContentInspector contentInspector, ArgumentLimits argumentLimits, PolicyFourEyes fourEyes,
                         PlatformTransactionManager transactionManager, Clock clock) {
        this.versions = versions;
        this.activations = activations;
        this.engine = engine;
        this.contentInspector = contentInspector;
        this.argumentLimits = argumentLimits;
        this.fourEyes = fourEyes;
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

    /** One version with its text and parsed rules. Version 0 is the bundled default, whether or not it is in force. */
    public PolicyVersionResponse get(int version, PolicyActor viewer) {
        if (version == BundledPolicy.VERSION) {
            return bundled(engine.activePolicy().version() == BundledPolicy.VERSION);
        }
        PolicyVersion found = find(version);
        return full(found, isInForce(found, engine.activePolicy()), viewer);
    }

    /** What is in force, what a rollback would restore, and whether the four-eyes rule is on. */
    public PolicyStateResponse state() {
        CompiledPolicy inForce = engine.activePolicy();
        List<PolicyVersion> active = versions.findByStatus(PolicyStatus.ACTIVE);
        Integer rollbackVersion = active.size() == 1 ? rollbackTarget(active.get(0).getVersion()) : null;
        return new PolicyStateResponse(inForce.version(), inForce.sha256(), inForce.version() == BundledPolicy.VERSION,
                rollbackVersion, fourEyes.enabled());
    }

    /** Activations and rollbacks, newest first. */
    public List<PolicyActivationEntry> history(int limit) {
        return activations.findAllByOrderByActivatedAtDesc(PageRequest.of(0, limit)).stream()
                .map(PolicyActivationEntry::from).toList();
    }

    /** Parses {@code yaml} with the same rules as a draft and checks the invariants. Stores nothing. */
    public PolicyValidateResponse validate(String yaml) {
        try {
            CompiledPolicy compiled = PolicyParser.parse(yaml, 1);
            return new PolicyValidateResponse(true, List.of(), PolicyRuleView.from(compiled),
                    PolicyRuleView.from(compiled.defaultRule()), PolicyInvariants.check(compiled));
        } catch (PolicyValidationException e) {
            return new PolicyValidateResponse(false, e.errors(), List.of(), null, List.of());
        }
    }

    /**
     * The policy the gateway enforces right now: the ACTIVE version, or, when startup had to fall back, the bundled
     * default as version 0 (status ACTIVE, created by "bundled").
     */
    public PolicyVersionResponse inForce(PolicyActor viewer) {
        CompiledPolicy inForce = engine.activePolicy();
        if (inForce.version() == BundledPolicy.VERSION) {
            return bundled(true);
        }
        PolicyVersion version = find(inForce.version());
        return full(version, isInForce(version, inForce), viewer);
    }

    private static PolicyVersionResponse bundled(boolean inForce) {
        CompiledPolicy policy = BundledPolicy.load();
        return new PolicyVersionResponse(BundledPolicy.VERSION, inForce ? PolicyStatus.ACTIVE : PolicyStatus.ARCHIVED,
                policy.sha256(), inForce ? "Bundled fail-safe default: the database had no valid ACTIVE policy at startup."
                : "Bundled fail-safe default. It is not in force.", "bundled",
                null, null, null, inForce, BundledPolicy.yaml(), null, null, null, null, PolicyRuleView.from(policy),
                PolicyRuleView.from(policy.defaultRule()), null);
    }

    private PolicyVersionResponse full(PolicyVersion version, boolean inForce, PolicyActor viewer) {
        List<PolicyRuleView> rules = null;
        PolicyRuleView defaultRule = null;
        try {
            CompiledPolicy compiled = PolicyParser.parse(version.getYaml(), version.getVersion());
            rules = PolicyRuleView.from(compiled);
            defaultRule = PolicyRuleView.from(compiled.defaultRule());
        } catch (PolicyValidationException e) {
            // Only possible if the row was changed outside the API. The text is still returned so it can be looked at.
            log.warn("Stored policy version {} does not parse.", version.getVersion());
        }
        return PolicyVersionResponse.full(version, inForce, rules, defaultRule, fourEyes.blockedReason(version, viewer));
    }

    // ------------------------------------------------------------------ drafts

    public PolicyVersionResponse createDraft(String yaml, String note, PolicyActor createdBy) {
        PolicyParser.parse(yaml, 1); // validation only: 422 with every error before anything is stored
        PolicyActor author = clean(createdBy);
        return locked(() -> transactions.execute(status -> {
            int next = versions.maxVersion() + 1;
            PolicyVersion draft = versions.save(new PolicyVersion(next, yaml, PolicyParser.sha256(yaml),
                    blankToNull(note), author, now()));
            return full(draft, false, author);
        }));
    }

    /** A draft after an edit, and the hash it had before (for the admin log). */
    public record DraftEdit(PolicyVersionResponse draft, String previousSha256) {
    }

    /**
     * Replaces a DRAFT's text and note. Refused (409) when the draft is not the one the editor started from: its sha256
     * or its updatedAt (which a change of the note alone also moves) differs.
     */
    public DraftEdit updateDraft(int version, String yaml, String note, PolicyActor editedBy, String expectedSha256,
                                 Instant expectedUpdatedAt) {
        PolicyParser.parse(yaml, version);
        PolicyActor editor = clean(editedBy);
        return locked(() -> transactions.execute(status -> {
            PolicyVersion draft = versions.lockByVersion(version).orElseThrow(() -> notFound(version));
            if (draft.getStatus() != PolicyStatus.DRAFT) {
                throw new ConflictException("Policy version " + version + " is " + draft.getStatus()
                        + " and cannot be edited. Only a DRAFT can be changed; create a new version instead.");
            }
            String previousSha256 = draft.getSha256();
            if ((expectedSha256 != null && !expectedSha256.equals(previousSha256))
                    || (expectedUpdatedAt != null && !expectedUpdatedAt.equals(draft.getUpdatedAt()))) {
                throw new ConflictException("Draft " + version + " was changed by " + lastChangedBy(draft)
                        + " after you opened it. Nothing was saved. Load the current draft and apply your change again.");
            }
            draft.editDraft(yaml, PolicyParser.sha256(yaml), blankToNull(note), editor, now());
            return new DraftEdit(full(versions.save(draft), false, editor), previousSha256);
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
                    inspection.verdict(), inspection.inspected() ? inspection.findings() : null,
                    current.getResourceSensitivity(), current.getReason()));
        }
        List<PolicyInvariants.Result> invariants = PolicyInvariants.check(candidate);
        return new PolicyTestResponse(version, inForce.version(), results, PolicyInvariants.allPassed(invariants),
                invariants, candidate.sha256());
    }

    // ------------------------------------------------------------------ activation

    /**
     * Makes {@code version} (DRAFT or ARCHIVED) the ACTIVE one. Refused (422) if it breaks an invariant, (409) if its
     * text or the version in force is not what the caller saw, and (403) by the four-eyes rule when that is on.
     */
    public PolicyActivationResponse activate(int version, PolicyActor activatedBy, String expectedSha256,
                                             Integer expectedActiveVersion) {
        return switchActive(() -> version, activatedBy, ActivationKind.ACTIVATE, expectedSha256, expectedActiveVersion);
    }

    /**
     * Re-activates the version that was ACTIVE before the current one (the from_version of the activation that made
     * the current version ACTIVE). Rolling back twice therefore returns to where you started. Refused (409) when
     * there is no previous version or when the version in force or the version to restore is not what the caller saw,
     * and (422) if that version breaks an invariant. The four-eyes rule does not apply, so one admin can always undo.
     */
    public PolicyActivationResponse rollback(PolicyActor activatedBy, Integer expectedActiveVersion,
                                             Integer expectedTargetVersion) {
        return switchActive(() -> {
            PolicyVersion current = currentActive();
            Integer target = rollbackTarget(current.getVersion());
            if (target == null) {
                throw new ConflictException("Policy version " + current.getVersion()
                        + " has no previous version to roll back to.");
            }
            if (expectedTargetVersion != null && !expectedTargetVersion.equals(target)) {
                throw new ConflictException("A rollback would now restore version " + target + ", not version "
                        + expectedTargetVersion + ". Nothing was changed. Reload and check again.");
            }
            return target;
        }, activatedBy, ActivationKind.ROLLBACK, null, expectedActiveVersion);
    }

    /** The version that was ACTIVE before {@code activeVersion} last became ACTIVE, or null. */
    private Integer rollbackTarget(int activeVersion) {
        return activations.findFirstByToVersionOrderByActivatedAtDesc(activeVersion)
                .map(PolicyActivation::getFromVersion).orElse(null);
    }

    private interface TargetVersion {
        int resolve();
    }

    private PolicyActivationResponse switchActive(TargetVersion target, PolicyActor activatedBy, ActivationKind kind,
                                                  String expectedSha256, Integer expectedActiveVersion) {
        PolicyActor actor = clean(activatedBy);
        return locked(() -> {
            Activation done = transactions.execute(status -> {
                requireActiveVersion(expectedActiveVersion);
                int version = target.resolve();
                PolicyVersion next = versions.lockByVersion(version).orElseThrow(() -> notFound(version));
                if (next.getStatus() == PolicyStatus.ACTIVE) {
                    throw new ConflictException("Policy version " + version + " is already ACTIVE.");
                }
                if (kind == ActivationKind.ACTIVATE) {
                    String blocked = fourEyes.blockedReason(next, actor);
                    if (blocked != null) {
                        throw new ForbiddenException(blocked);
                    }
                }
                CompiledPolicy compiled = PolicyParser.parse(next.getYaml(), version);
                if (!compiled.sha256().equals(next.getSha256())) {
                    throw new ConflictException("Policy version " + version
                            + " does not match its stored sha256: it was changed outside the API. Nothing was changed.");
                }
                if (expectedSha256 != null && !expectedSha256.equals(compiled.sha256())) {
                    throw new ConflictException("Policy version " + version + " was changed by " + lastChangedBy(next)
                            + " after you reviewed it. Nothing was activated. Review the current text and try again.");
                }
                List<PolicyInvariants.Result> invariants = PolicyInvariants.check(compiled);
                if (!PolicyInvariants.allPassed(invariants)) {
                    throw new PolicyInvariantViolationException(version, invariants);
                }

                Instant now = now();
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
                activations.save(new PolicyActivation(previous, version, actor, now, kind));
                return new Activation(compiled, new PolicyActivationResponse(version, previous, kind, actor.label(), now,
                        invariants, actor.operatorId(), compiled.sha256()));
            });
            Objects.requireNonNull(done, "activation");
            // Committed: only now does the gateway switch, atomically, to the new snapshot.
            engine.install(done.compiled());
            log.info("Policy version {} is now ACTIVE ({} by '{}', previous {}).", done.response().version(), kind,
                    actor.label(), done.response().previousVersion());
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

    /**
     * 409 unless {@code expected} is the version in force. The database is checked too, so that an activation made by
     * another backend instance is not silently replaced.
     */
    private void requireActiveVersion(Integer expected) {
        if (expected == null) {
            return;
        }
        int inForce = engine.activePolicy().version();
        if (expected != inForce) {
            throw new ConflictException("Version " + inForce + " is in force now, not version " + expected
                    + ". Someone changed the policy after you opened it. Nothing was changed. Reload and check again.");
        }
        if (inForce != BundledPolicy.VERSION && currentActive().getVersion() != inForce) {
            throw new ConflictException("The database has another ACTIVE policy version than this backend enforces. "
                    + "Nothing was changed. Restart the backend to load it.");
        }
    }

    private static String lastChangedBy(PolicyVersion version) {
        return version.getLastEditedBy() != null ? version.getLastEditedBy() : "someone";
    }

    /** Microseconds, as the database stores them, so that an updatedAt returned now equals the one read back later. */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    private static PolicyActor clean(PolicyActor actor) {
        return new PolicyActor(label(actor.label()), actor.operatorId());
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
