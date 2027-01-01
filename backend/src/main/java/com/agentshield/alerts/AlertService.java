package com.agentshield.alerts;

import com.agentshield.exception.ConflictException;
import com.agentshield.exception.ResourceNotFoundException;
import com.agentshield.exception.TooManyRequestsException;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Hands committed alerts to every ready channel's worker, and reports and tests the channels. */
@Service
public class AlertService {

    private static final Logger log = LoggerFactory.getLogger(AlertService.class);

    static final Duration TEST_INTERVAL = Duration.ofSeconds(10);

    private final List<ChannelWorker> workers;
    private final Clock clock;
    private final Map<String, Instant> lastTests = new ConcurrentHashMap<>();

    public AlertService(List<AlertChannel> channels, Clock clock,
                        @Value("${agentshield.alerts.console-url:}") String consoleUrl) {
        String publicUrl = AlertFormatter.publicUrl(consoleUrl);
        if (publicUrl == null && !consoleUrl.isBlank()) {
            log.warn("AGENTSHIELD_ALERTS_CONSOLE_URL is not a public HTTPS address, so alerts contain no link.");
        }
        AlertFormatter formatter = new AlertFormatter(publicUrl);
        this.clock = clock;
        this.workers = channels.stream().map(channel -> new ChannelWorker(channel, formatter, clock)).toList();
    }

    @PostConstruct
    void start() {
        for (ChannelWorker worker : workers) {
            AlertChannel channel = worker.channel();
            if (channel.ready()) {
                worker.start();
                log.info("Alert channel {} is on.", channel.id());
            } else if (channel.enabled()) {
                log.warn("Alert channel {} is switched on but cannot send: {}", channel.id(), channel.problem());
            }
        }
    }

    @PreDestroy
    void stop() {
        workers.stream().filter(worker -> worker.channel().ready()).parallel().forEach(ChannelWorker::close);
    }

    /** Runs only when the gateway's transaction has committed: a rolled-back decision is never alerted. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onAlert(AlertEvent event) {
        for (ChannelWorker worker : workers) {
            if (worker.channel().ready()) {
                worker.offer(event);
            }
        }
    }

    public List<AlertChannelStatus> status() {
        return workers.stream().map(AlertService::status).toList();
    }

    /** Sends a test message now and waits for the result, which the channel's own timeouts bound. */
    public AlertTestResult test(String id) {
        ChannelWorker worker = workers.stream().filter(w -> w.channel().id().equals(id)).findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Unknown alert channel."));
        AlertChannel channel = worker.channel();
        if (!channel.ready()) {
            throw new ConflictException(channel.enabled() ? channel.name() + " cannot send: " + channel.problem()
                    : channel.name() + " alerts are off. Run scripts/setup-alerts.sh " + id + ".");
        }
        limitTests(id);
        try {
            channel.send(AlertFormatter.test(clock.instant()));
            worker.recordSent();
            return new AlertTestResult(id, true, "Test alert sent.");
        } catch (AlertDeliveryException e) {
            worker.recordFailure(e.getMessage(), 0);
            return new AlertTestResult(id, false, e.getMessage());
        }
    }

    private void limitTests(String id) {
        Instant now = clock.instant();
        Instant allowed = lastTests.compute(id, (key, last) ->
                last != null && now.isBefore(last.plus(TEST_INTERVAL)) ? last : now);
        if (allowed != now) {
            long wait = Math.max(1, Duration.between(now, allowed.plus(TEST_INTERVAL)).toSeconds());
            throw new TooManyRequestsException("Wait " + wait + " s before the next test.", wait);
        }
    }

    private static AlertChannelStatus status(ChannelWorker worker) {
        AlertChannel channel = worker.channel();
        ChannelWorker.Health health = worker.health();
        AlertChannelStatus.State state = channel.ready() ? AlertChannelStatus.State.ON
                : channel.enabled() ? AlertChannelStatus.State.MISCONFIGURED : AlertChannelStatus.State.OFF;
        return new AlertChannelStatus(channel.id(), channel.name(), state, channel.maskedRecipient(),
                channel.enabled() ? channel.problem() : null, health.lastSentAt(), health.lastFailureAt(),
                health.lastError(), health.sent(), health.failed());
    }
}
