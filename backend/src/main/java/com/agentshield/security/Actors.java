package com.agentshield.security;

import com.agentshield.operator.OperatorPrincipal;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Optional;

/** Who is acting on the console API, for the admin audit log and review attribution. */
public final class Actors {

    /** Actor name recorded for requests authenticated with the break-glass X-Admin-API-Key. */
    public static final String ADMIN_KEY = "admin-key";

    private Actors() {
    }

    /** The signed-in operator, if this request was authenticated by an operator session. */
    public static Optional<OperatorPrincipal> currentOperator() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && auth.getPrincipal() instanceof OperatorPrincipal operator) {
            return Optional.of(operator);
        }
        return Optional.empty();
    }

    /** The operator's email, "admin-key" for the admin key, or "anonymous". */
    public static String current() {
        Optional<OperatorPrincipal> operator = currentOperator();
        if (operator.isPresent()) {
            return operator.get().email();
        }
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && AdminApiKeyAuthenticationFilter.PRINCIPAL.equals(auth.getPrincipal())) {
            return ADMIN_KEY;
        }
        return "anonymous";
    }
}
