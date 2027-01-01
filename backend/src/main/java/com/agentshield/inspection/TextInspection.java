package com.agentshield.inspection;

import java.util.List;

/**
 * Result of inspecting tool output: the verdict, redacted findings and the content with each finding replaced.
 *
 * @param promptInjection whether any finding, also one past the findings that are kept, was a possible prompt injection
 */
public record TextInspection(InspectionVerdict verdict, List<Finding> findings, int totalFindings,
                             String redactedContent, boolean promptInjection) {
}
