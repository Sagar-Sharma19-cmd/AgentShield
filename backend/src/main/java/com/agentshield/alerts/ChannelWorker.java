package com.agentshield.alerts;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicIntegerArray;

/**
 * Delivers alerts to ONE channel on its own thread and from its own bounded queue, so a slow or failing channel never
 * holds up another one or the gateway.
 *
 * Held reviews go out at once. Other alerts go out at once or in groups, as {@link DeliveryRules} says. Alerts over the
 * limit join the next group. A temporary failure is retried a few times at once and then with the next groups; after that
 * the alert is dropped, logged and counted. When a service says how long to wait, nothing is sent to it before then.
 * Everything is in memory: the console and the audit log stay the record.
 */
final class ChannelWorker {

    private static final Logger log = LoggerFactory.getLogger(ChannelWorker.class);

    static final int QUEUE_CAPACITY = 500;
    /** Waits before the second and third attempt. */
    private static final List<Duration> RETRY_DELAYS = List.of(Duration.ofSeconds(2), Duration.ofSeconds(5));
    /** A longer wait does not hold up the worker: the alerts go into a group that is sent afterwards. */
    private static final Duration MAX_PAUSE = Duration.ofSeconds(30);
    private static final int MAX_GROUP_ATTEMPTS = 3;
    private static final Duration TICK = Duration.ofMillis(250);
    private static final Duration SHUTDOWN_WAIT = Duration.ofSeconds(8);

    private final AlertChannel channel;
    private final DeliveryRules rules;
    private final AlertFormatter formatter;
    private final Clock clock;
    private final BlockingQueue<AlertEvent> queue = new ArrayBlockingQueue<>(QUEUE_CAPACITY);
    private final AtomicIntegerArray notQueued = new AtomicIntegerArray(AlertType.values().length);
    private final Thread thread;
    private volatile boolean closing;

    // Used only by the worker thread.
    private final Deque<Long> sentAt = new ArrayDeque<>();
    private AlertGroup group = new AlertGroup();
    private long groupDueAt;
    private long waitUntil = System.nanoTime();

    private Instant lastSentAt;
    private Instant lastFailureAt;
    private String lastError;
    private long sent;
    private long failed;

    /** What happened since the backend started. {@code sent} counts messages, {@code failed} counts alerts lost. */
    record Health(Instant lastSentAt, Instant lastFailureAt, String lastError, long sent, long failed) {
    }

    ChannelWorker(AlertChannel channel, AlertFormatter formatter, Clock clock) {
        this.channel = channel;
        this.rules = channel.rules();
        this.formatter = formatter;
        this.clock = clock;
        this.thread = new Thread(this::run, "alerts-" + channel.id());
        this.thread.setDaemon(true);
    }

    AlertChannel channel() {
        return channel;
    }

    void start() {
        thread.start();
    }

    /** Never blocks. When the queue is full the alert is only counted, and the count is in the next group. */
    void offer(AlertEvent event) {
        if (!queue.offer(event)) {
            notQueued.incrementAndGet(event.type().ordinal());
        }
    }

    /** Sends what is waiting as one last message, for a few seconds at most. */
    void close() {
        closing = true;
        try {
            thread.join(SHUTDOWN_WAIT.toMillis());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    synchronized Health health() {
        return new Health(lastSentAt, lastFailureAt, lastError, sent, failed);
    }

    synchronized void recordSent() {
        lastSentAt = clock.instant();
        sent++;
    }

    synchronized void recordFailure(String error, int alertsLost) {
        lastFailureAt = clock.instant();
        lastError = error;
        failed += alertsLost;
    }

    private void run() {
        while (!closing) {
            try {
                AlertEvent event = queue.poll(TICK.toMillis(), TimeUnit.MILLISECONDS);
                if (event != null) {
                    handle(event);
                }
                collectNotQueued();
                if (!group.isEmpty() && System.nanoTime() - groupDueAt >= 0 && !waiting()) {
                    flush();
                }
            } catch (InterruptedException e) {
                return;
            } catch (RuntimeException e) {
                log.warn("Alert channel {} skipped an alert ({}).", channel.id(), e.getClass().getSimpleName());
            }
        }
        for (AlertEvent event = queue.poll(); event != null; event = queue.poll()) {
            addToGroup(event);
        }
        collectNotQueued();
        if (!group.isEmpty()) {
            flush();
        }
    }

    private void handle(AlertEvent event) {
        boolean urgent = event.type().needsPerson();
        if ((!urgent && rules.groupOthers()) || waiting() || !withinLimit(urgent)) {
            addToGroup(event);
            return;
        }
        AlertDeliveryException failure = deliver(formatter.single(event));
        if (failure == null) {
            return;
        }
        if (failure.retryable()) {
            addToGroup(event);
            recordFailure(failure.getMessage(), 0);
        } else {
            lose(failure, 1);
        }
    }

    private void flush() {
        AlertGroup due = group;
        group = new AlertGroup();
        AlertDeliveryException failure = deliver(formatter.group(due));
        if (failure == null) {
            return;
        }
        if (failure.retryable() && !closing && due.addFailure() < MAX_GROUP_ATTEMPTS) {
            group = due;
            groupDueAt = System.nanoTime() + rules.groupInterval().toNanos();
            recordFailure(failure.getMessage(), 0);
        } else {
            lose(failure, due.total());
        }
    }

    private boolean waiting() {
        return System.nanoTime() - waitUntil < 0;
    }

    private void lose(AlertDeliveryException failure, int alerts) {
        recordFailure(failure.getMessage(), alerts);
        log.warn("Alert channel {} could not deliver {} alert(s): {}", channel.id(), alerts, failure.getMessage());
    }

    /** Sends, retrying a temporary failure a few times. Returns the failure, or null when it was delivered. */
    private AlertDeliveryException deliver(AlertMessage message) {
        for (int attempt = 1; ; attempt++) {
            try {
                channel.send(message);
                recordSent();
                return null;
            } catch (AlertDeliveryException e) {
                if (e.retryAfter() != null) {
                    waitUntil = System.nanoTime() + e.retryAfter().toNanos();
                }
                if (attempt > RETRY_DELAYS.size() || !e.retryable() || closing) {
                    return e;
                }
                Duration delay = e.retryAfter() != null ? e.retryAfter() : RETRY_DELAYS.get(attempt - 1);
                if (delay.compareTo(MAX_PAUSE) > 0 || !pause(delay)) {
                    return e;
                }
            } catch (RuntimeException e) {
                return AlertDeliveryException.permanent("Unexpected error (" + e.getClass().getSimpleName() + ").");
            }
        }
    }

    private boolean pause(Duration delay) {
        try {
            long until = System.nanoTime() + delay.toNanos();
            while (System.nanoTime() - until < 0) {
                if (closing) {
                    return false;
                }
                Thread.sleep(Math.min(50, delay.toMillis() + 1));
            }
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private boolean withinLimit(boolean urgent) {
        long now = System.nanoTime();
        while (!sentAt.isEmpty() && now - sentAt.peekFirst() >= rules.window().toNanos()) {
            sentAt.removeFirst();
        }
        int limit = urgent ? rules.maxImmediate() : Math.max(1, rules.maxImmediate() / 2);
        if (sentAt.size() >= limit) {
            return false;
        }
        sentAt.addLast(now);
        return true;
    }

    private void addToGroup(AlertEvent event) {
        startGroup();
        group.add(event);
    }

    private void collectNotQueued() {
        for (AlertType type : AlertType.values()) {
            int number = notQueued.getAndSet(type.ordinal(), 0);
            if (number > 0) {
                startGroup();
                group.count(type, number);
            }
        }
    }

    private void startGroup() {
        if (group.isEmpty()) {
            groupDueAt = System.nanoTime() + rules.groupInterval().toNanos();
        }
    }
}
