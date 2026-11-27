package com.agentshield.auth;

import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Per-email login throttle (Phase L1). After {@link #MAX_FAILURES} failed logins for one email within
 * {@link #WINDOW}, each further attempt for that email is accepted only {@link #DELAY} after the previous attempt;
 * earlier attempts get 429 with Retry-After and are not checked against the password at all. A successful login
 * clears the email's record.
 *
 * Unknown emails are throttled exactly like known ones, so the throttle reveals nothing about which accounts exist.
 *
 * Limitations (documented): the state is in memory, per backend instance, and is lost on restart. It slows online
 * guessing against one account; it is not a defence against guessing spread across many accounts or IPs.
 */
@Component
public class LoginThrottle {

    public static final int MAX_FAILURES = 5;
    public static final Duration WINDOW = Duration.ofMinutes(15);
    public static final Duration DELAY = Duration.ofSeconds(30);
    /** Above this many tracked emails, records older than the window are pruned. */
    private static final int PRUNE_THRESHOLD = 10_000;

    private final Clock clock;
    private final Map<String, Entry> entries = new ConcurrentHashMap<>();

    public LoginThrottle(Clock clock) {
        this.clock = clock;
    }

    private static final class Entry {
        final Deque<Instant> failures = new ArrayDeque<>();
        Instant lastAttempt;
    }

    /**
     * Reserves an attempt for {@code email}. Returns 0 when the attempt may proceed, otherwise the number of seconds
     * to wait (at least 1). Atomic per email, so a burst of parallel attempts cannot all slip past the delay.
     */
    public long tryAcquire(String email) {
        Instant now = clock.instant();
        long[] wait = {0};
        entries.compute(email, (key, entry) -> {
            if (entry == null) {
                return null;
            }
            prune(entry, now);
            if (entry.failures.size() >= MAX_FAILURES && entry.lastAttempt != null) {
                Instant allowedAt = entry.lastAttempt.plus(DELAY);
                if (now.isBefore(allowedAt)) {
                    wait[0] = Math.max(1, Duration.between(now, allowedAt).toSeconds() + 1);
                    return entry;
                }
            }
            entry.lastAttempt = now;
            return entry.failures.isEmpty() ? null : entry;
        });
        return wait[0];
    }

    public void recordFailure(String email) {
        Instant now = clock.instant();
        if (entries.size() > PRUNE_THRESHOLD) {
            pruneAll(now);
        }
        entries.compute(email, (key, entry) -> {
            Entry e = entry == null ? new Entry() : entry;
            prune(e, now);
            e.failures.addLast(now);
            e.lastAttempt = now;
            return e;
        });
    }

    public void recordSuccess(String email) {
        entries.remove(email);
    }

    private static void prune(Entry entry, Instant now) {
        Instant cutoff = now.minus(WINDOW);
        while (!entry.failures.isEmpty() && entry.failures.peekFirst().isBefore(cutoff)) {
            entry.failures.removeFirst();
        }
    }

    private void pruneAll(Instant now) {
        entries.forEach((email, entry) -> entries.computeIfPresent(email, (k, e) -> {
            prune(e, now);
            return e.failures.isEmpty() ? null : e;
        }));
    }
}
