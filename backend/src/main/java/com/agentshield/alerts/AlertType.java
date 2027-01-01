package com.agentshield.alerts;

/** The gateway outcomes that are alerted. An ALLOW never is. */
public enum AlertType {
    /** The request waits for a person. Always sent as soon as possible. */
    HELD_FOR_REVIEW("REVIEW", "REVIEW needed", "held for review"),
    /** The request was denied. */
    DENIED("DENY", "DENY", "denied"),
    /** A possible prompt injection was redacted from tool output. Output redacted only for personal data is not alerted. */
    INJECTION_REDACTED("REDACTED", "REDACTED output", "redacted"),
    /** Tool output held a secret, so the caller is told to withhold it. */
    OUTPUT_WITHHELD("WITHHELD", "WITHHELD output", "withheld");

    private final String label;
    private final String subject;
    private final String plural;

    AlertType(String label, String subject, String plural) {
        this.label = label;
        this.subject = subject;
        this.plural = plural;
    }

    /** One word for a list line. */
    public String label() {
        return label;
    }

    /** How a single alert is titled. */
    public String subject() {
        return subject;
    }

    /** Used after a count: "3 denied". */
    public String plural() {
        return plural;
    }

    public boolean needsPerson() {
        return this == HELD_FOR_REVIEW;
    }
}
