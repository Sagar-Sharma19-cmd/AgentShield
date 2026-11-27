package com.agentshield.operator;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/** Request and response bodies of the operator API. No response ever carries a password or a hash. */
public final class OperatorDtos {

    private OperatorDtos() {
    }

    /** POST /api/v1/operators. */
    public record CreateOperatorRequest(
            @NotBlank(message = "email is required")
            @Email(message = "email must be a valid email address")
            @Size(max = 254, message = "email must be at most 254 characters")
            String email,

            @NotBlank(message = "displayName is required")
            @Size(max = 100, message = "displayName must be at most 100 characters")
            String displayName,

            @NotNull(message = "role is required")
            OperatorRole role,

            @NotNull(message = "password is required")
            @Size(min = OperatorService.MIN_PASSWORD_LENGTH, max = OperatorService.MAX_PASSWORD_LENGTH,
                    message = "password must be " + OperatorService.MIN_PASSWORD_LENGTH + "-"
                            + OperatorService.MAX_PASSWORD_LENGTH + " characters")
            String password) {

        /** Never prints the password. */
        @Override
        public String toString() {
            return "CreateOperatorRequest{role=" + role + "}";
        }
    }

    /** PATCH /api/v1/operators/{id}: change the role, the status, or both. */
    public record UpdateOperatorRequest(OperatorRole role, OperatorStatus status) {
    }

    public record OperatorResponse(UUID id, String email, String displayName, OperatorRole role, OperatorStatus status,
                                   Instant createdAt, Instant lastLoginAt) {
        public static OperatorResponse from(Operator o) {
            return new OperatorResponse(o.getId(), o.getEmail(), o.getDisplayName(), o.getRole(), o.getStatus(),
                    o.getCreatedAt(), o.getLastLoginAt());
        }
    }
}
