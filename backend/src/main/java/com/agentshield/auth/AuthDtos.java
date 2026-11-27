package com.agentshield.auth;

import com.agentshield.operator.OperatorPrincipal;
import com.agentshield.operator.OperatorRole;

import java.util.UUID;

/** Bodies of /api/v1/auth/**. Passwords and tokens are never echoed back or printed by toString. */
public final class AuthDtos {

    private AuthDtos() {
    }

    public record LoginRequest(String email, String password) {
        @Override
        public String toString() {
            return "LoginRequest{}";
        }
    }

    public record SetupRequest(String token, String email, String displayName, String password) {
        @Override
        public String toString() {
            return "SetupRequest{}";
        }
    }

    /**
     * The signed-in operator. With the break-glass admin key, {@code breakGlass} is true, id and email are null and
     * the role is ADMIN.
     */
    public record MeResponse(UUID id, String email, String displayName, OperatorRole role, boolean breakGlass) {
        static MeResponse of(OperatorPrincipal p) {
            return new MeResponse(p.id(), p.email(), p.displayName(), p.role(), false);
        }

        static MeResponse adminKey() {
            return new MeResponse(null, null, "Admin API key", OperatorRole.ADMIN, true);
        }
    }

    public record SetupStatusResponse(boolean setupRequired) {
    }

    public record CsrfResponse(String headerName, String token) {
    }
}
