package com.agentshield.alerts;

import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

/**
 * Writes alerts as plain text. The same content goes to every channel. An alert only informs: it says where to look and
 * holds nothing that approves or rejects a request.
 */
final class AlertFormatter {

    private static final String PREFIX = "[AgentShield] ";
    /** Listing stops here, so the count and the last lines fit into one Telegram message. */
    private static final int MAX_LIST_LENGTH = 3_000;
    private static final DateTimeFormatter DATE_TIME =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss 'UTC'").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm:ss").withZone(ZoneOffset.UTC);

    private final String publicUrl;

    /** @param publicUrl a result of {@link #publicUrl}: null when alerts must not hold a link */
    AlertFormatter(String publicUrl) {
        this.publicUrl = publicUrl;
    }

    /**
     * The address without a trailing slash when it is a public HTTPS address, otherwise null. A name on this computer or
     * a private network would be a dead link on a phone, and over plain HTTP the sign-in would not be protected.
     */
    static String publicUrl(String configured) {
        try {
            URI uri = new URI(configured == null ? "" : configured.trim());
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            boolean local = !host.contains(".") || host.startsWith("[")
                    || List.of(".localhost", ".local", ".internal", ".lan", ".home.arpa").stream().anyMatch(host::endsWith);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || local || uri.getRawUserInfo() != null
                    || uri.getRawQuery() != null || uri.getRawFragment() != null) {
                return null;
            }
            if (host.matches("[0-9.]+")) {
                InetAddress address = InetAddress.getByName(host);
                if (address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isLinkLocalAddress()
                        || address.isAnyLocalAddress()) {
                    return null;
                }
            }
            return uri.toString().replaceAll("/+$", "");
        } catch (URISyntaxException | UnknownHostException e) {
            return null;
        }
    }

    AlertMessage single(AlertEvent e) {
        StringBuilder body = new StringBuilder();
        body.append(switch (e.type()) {
            case HELD_FOR_REVIEW -> "A request is waiting for a person to approve or reject it.";
            case DENIED -> "AgentShield denied a request.";
            case INJECTION_REDACTED -> "Tool output held a possible prompt injection. It was redacted.";
            case OUTPUT_WITHHELD -> "Tool output held a secret. The agent was told to withhold it.";
        }).append("\n\n");
        if (e.reviewId() != null) {
            line(body, "Review", e.reviewId().toString());
        }
        if (e.expiresAt() != null) {
            line(body, "Expires", DATE_TIME.format(e.expiresAt()));
        }
        line(body, "Agent", e.agent());
        line(body, "Tool", e.tool());
        line(body, "Action", e.action());
        line(body, "Resource", e.resource());
        line(body, "Risk", e.riskScore() + "/100");
        line(body, "Reason", e.reason());
        line(body, "Time", DATE_TIME.format(e.at()));
        body.append('\n').append(where(e.type().needsPerson()));
        return new AlertMessage(subject(e.type().subject(), e.agent()), body.toString());
    }

    AlertMessage group(AlertGroup group) {
        List<AlertEvent> events = group.listed();
        if (group.total() == 1 && events.size() == 1) {
            return single(events.get(0));
        }
        String summary = group.counts().entrySet().stream()
                .map(entry -> entry.getValue() + " " + entry.getKey().plural())
                .collect(Collectors.joining(", "));
        StringBuilder list = new StringBuilder();
        int listed = 0;
        for (AlertEvent e : events) {
            String item = item(e);
            if (list.length() + item.length() > MAX_LIST_LENGTH) {
                break;
            }
            list.append(item);
            listed++;
        }
        StringBuilder body = new StringBuilder(summary).append(".\n\n").append(list);
        int more = group.total() - listed;
        if (more > 0) {
            body.append("and ").append(more).append(" more\n");
        }
        body.append("\nTimes are UTC.\n").append(where(group.counts().containsKey(AlertType.HELD_FOR_REVIEW)));
        return new AlertMessage(subject(summary, agents(events)), body.toString());
    }

    private static String item(AlertEvent e) {
        String item = TIME.format(e.at()) + "  " + e.type().label() + "  " + e.agent() + "  " + e.action() + " "
                + e.tool() + "  " + AlertText.oneLine(e.resource(), 80) + "\n";
        if (e.reviewId() != null) {
            item += "  review " + e.reviewId()
                    + (e.expiresAt() == null ? "" : ", expires " + TIME.format(e.expiresAt())) + "\n";
        }
        return item;
    }

    private String where(boolean review) {
        String page = review ? "Reviews" : "Activity";
        return publicUrl == null ? "Open " + page + " in the AgentShield console"
                : page + ": " + publicUrl + (review ? "/reviews" : "/activity");
    }

    static AlertMessage test(Instant now) {
        return new AlertMessage(PREFIX + "Test alert",
                "This is a test from Settings > Alerts. Alerts can reach you here.\n\nTime: " + DATE_TIME.format(now));
    }

    private static String agents(List<AlertEvent> listed) {
        List<String> names = listed.stream().map(AlertEvent::agent).distinct().toList();
        if (names.isEmpty()) {
            return "several agents";
        }
        int others = names.size() - 1;
        return names.get(0) + (others == 0 ? "" : " and " + others + " other" + (others == 1 ? "" : "s"));
    }

    private static String subject(String what, String agent) {
        return AlertText.oneLine(PREFIX + what + ": " + agent, 150);
    }

    private static void line(StringBuilder body, String label, String value) {
        body.append(label).append(": ").append(value).append('\n');
    }
}
