package com.agentshield.alerts;

/** Result of POST /api/v1/alerts/{id}/test. {@code message} is safe to show. */
public record AlertTestResult(String id, boolean delivered, String message) {
}
