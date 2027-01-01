package com.agentshield.alerts;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** Alerts waiting to be sent as one message. Bounded: past the first {@link #MAX_LISTED} of a kind they are only counted. */
final class AlertGroup {

    static final int MAX_LISTED = 20;

    private final List<AlertEvent> reviews = new ArrayList<>();
    private final List<AlertEvent> others = new ArrayList<>();
    private final Map<AlertType, Integer> counts = new EnumMap<>(AlertType.class);

    /** Failed attempts to send this group. */
    private int failures;

    int addFailure() {
        return ++failures;
    }

    void add(AlertEvent event) {
        List<AlertEvent> list = event.type().needsPerson() ? reviews : others;
        if (list.size() < MAX_LISTED) {
            list.add(event);
        }
        count(event.type(), 1);
    }

    /** Alerts known only by number, because the channel's queue was full. */
    void count(AlertType type, int number) {
        if (number > 0) {
            counts.merge(type, number, Integer::sum);
        }
    }

    Map<AlertType, Integer> counts() {
        return counts;
    }

    int total() {
        return counts.values().stream().mapToInt(Integer::intValue).sum();
    }

    boolean isEmpty() {
        return counts.isEmpty();
    }

    /** At most {@link #MAX_LISTED} alerts, held reviews first. */
    List<AlertEvent> listed() {
        List<AlertEvent> all = new ArrayList<>(reviews);
        all.addAll(others.subList(0, Math.min(others.size(), MAX_LISTED - reviews.size())));
        return all;
    }
}
