package com.agentshield.policy;

/**
 * One problem in a policy document. {@code line} is 1-based; null when the problem is not tied to a line
 * (for example a document over the size limit).
 */
public record PolicyValidationError(Integer line, String message) {
}
