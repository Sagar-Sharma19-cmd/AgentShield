package com.agentshield.security;

import com.agentshield.operator.Operator;
import com.agentshield.operator.OperatorPrincipal;
import com.agentshield.operator.OperatorRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

/**
 * Re-reads the signed-in operator on every session-authenticated request (one primary-key lookup).
 *
 * - Operator deleted or DISABLED: the session is invalidated and the request continues unauthenticated (401).
 * - Role, name or email changed: the principal is replaced, so the new role applies to this request already.
 *
 * Requests authenticated by the admin key are untouched.
 */
public class OperatorSessionFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(OperatorSessionFilter.class);

    private final OperatorRepository operators;
    private final SecurityContextRepository contextRepository;

    public OperatorSessionFilter(OperatorRepository operators, SecurityContextRepository contextRepository) {
        this.operators = operators;
        this.contextRepository = contextRepository;
    }

    /** The authentication stored in the session for this operator. */
    public static Authentication authenticationFor(OperatorPrincipal principal) {
        return UsernamePasswordAuthenticationToken.authenticated(principal, null,
                List.of(new SimpleGrantedAuthority(principal.role().authority())));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof OperatorPrincipal current) {
            Optional<Operator> operator = operators.findById(current.id());
            if (operator.isEmpty() || !operator.get().isActive()) {
                log.info("Ending session of operator {}: account is disabled or removed.", current.id());
                HttpSession session = request.getSession(false);
                if (session != null) {
                    session.invalidate();
                }
                SecurityContextHolder.clearContext();
            } else {
                OperatorPrincipal fresh = OperatorPrincipal.of(operator.get());
                if (!fresh.equals(current)) {
                    SecurityContext context = SecurityContextHolder.createEmptyContext();
                    context.setAuthentication(authenticationFor(fresh));
                    SecurityContextHolder.setContext(context);
                    contextRepository.saveContext(context, request, response);
                }
            }
        }
        chain.doFilter(request, response);
    }
}
