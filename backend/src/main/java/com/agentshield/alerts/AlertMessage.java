package com.agentshield.alerts;

/** What a channel delivers: a one-line subject (decision and agent, never a resource) and a plain-text body. */
public record AlertMessage(String subject, String body) {
}
