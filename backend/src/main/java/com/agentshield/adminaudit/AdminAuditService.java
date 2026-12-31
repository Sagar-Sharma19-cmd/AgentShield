package com.agentshield.adminaudit;

import com.agentshield.security.Actors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.util.List;

/**
 * Writes and verifies the hash-chained admin audit log (V16).
 *
 * Appends are serialized in this JVM (one lock around read-head + insert + commit), each in its own transaction,
 * so two concurrent appends cannot link to the same previous row. This assumes ONE backend instance, which is the
 * current deployment; several instances would need a database lock. Recording is best effort: a failure is logged
 * at ERROR and does not undo or fail the action being recorded. Values are never secrets: callers pass ids, names,
 * roles and statuses only, never passwords, hashes, tokens or keys.
 */
@Service
public class AdminAuditService {

    private static final Logger log = LoggerFactory.getLogger(AdminAuditService.class);
    private static final int VERIFY_PAGE = 500;

    private final AdminAuditRepository repository;
    private final TransactionTemplate newTransaction;
    private final Clock clock;
    private final Object appendLock = new Object();

    public AdminAuditService(AdminAuditRepository repository, PlatformTransactionManager transactionManager, Clock clock) {
        this.repository = repository;
        this.newTransaction = new TransactionTemplate(transactionManager);
        this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.clock = clock;
    }

    /** Records an action by the current principal (operator email, or "admin-key" for the break-glass key). */
    public void record(AdminAction action, String target, String detail) {
        recordAs(Actors.current(), action, target, detail);
    }

    public void recordAs(String actor, AdminAction action, String target, String detail) {
        try {
            synchronized (appendLock) {
                newTransaction.executeWithoutResult(status -> append(actor, action, target, detail));
            }
        } catch (RuntimeException e) {
            log.error("Could not write admin audit row for action {}: {}", action, e.getClass().getSimpleName());
        }
    }

    private void append(String actor, AdminAction action, String target, String detail) {
        String prev = repository.findTopByOrderByIdDesc().map(AdminAuditEntry::getHash).orElse(AdminAuditHasher.GENESIS);
        Instant at = AdminAuditHasher.normalize(clock.instant());
        String safeActor = truncate(actor == null || actor.isBlank() ? "unknown" : actor, 254);
        String safeTarget = truncate(target, 255);
        String safeDetail = truncate(detail, 1000);
        String hash = AdminAuditHasher.hash(prev, at, safeActor, action.name(), safeTarget, safeDetail);
        repository.save(new AdminAuditEntry(at, safeActor, action.name(), safeTarget, safeDetail, prev, hash));
    }

    /** Recomputes the whole chain in id order and reports the first broken row, if any. */
    public ChainVerification verify() {
        String expectedPrev = AdminAuditHasher.GENESIS;
        long checked = 0;
        long afterId = Long.MIN_VALUE;
        while (true) {
            List<AdminAuditEntry> page = repository.findByIdGreaterThanOrderByIdAsc(afterId, PageRequest.of(0, VERIFY_PAGE));
            if (page.isEmpty()) {
                return ChainVerification.ok(checked);
            }
            for (AdminAuditEntry entry : page) {
                checked++;
                if (!entry.getPrevHash().equals(expectedPrev)) {
                    return ChainVerification.broken(checked, entry.getId(),
                            "prev_hash does not match the previous row's hash (a row before it was changed or removed).");
                }
                if (!AdminAuditHasher.hash(entry).equals(entry.getHash())) {
                    return ChainVerification.broken(checked, entry.getId(), "hash does not match the row's contents (the row was changed).");
                }
                expectedPrev = entry.getHash();
                afterId = entry.getId();
            }
        }
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }
}
