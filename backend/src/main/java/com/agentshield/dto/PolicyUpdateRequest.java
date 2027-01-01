package com.agentshield.dto;

import com.agentshield.policy.PolicyParser;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * Body of PUT /api/v1/policies/{version}: replaces a DRAFT's YAML and note.
 *
 * @param editedBy          typed label (default "admin") with the admin key, ignored for a signed-in operator
 * @param expectedSha256    sha256 of the draft the editor started from
 * @param expectedUpdatedAt updatedAt of that draft; also catches a change of the note alone
 *
 * The two expected values are required for a signed-in operator and optional with the admin key (older clients). A
 * value that no longer holds is a 409.
 */
public record PolicyUpdateRequest(
        @NotBlank(message = "yaml is required")
        @Size(max = PolicyParser.MAX_CODE_POINTS, message = "yaml must be at most " + PolicyParser.MAX_CODE_POINTS + " characters")
        String yaml,
        @Size(max = 500, message = "note must be at most 500 characters")
        String note,
        @Size(max = 100, message = "editedBy must be at most 100 characters")
        String editedBy,
        @Size(max = 64, message = "expectedSha256 must be at most 64 characters")
        String expectedSha256,
        Instant expectedUpdatedAt) {
}
