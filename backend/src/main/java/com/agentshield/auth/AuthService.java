package com.agentshield.auth;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.exception.BadRequestException;
import com.agentshield.exception.TooManyRequestsException;
import com.agentshield.exception.UnauthorizedException;
import com.agentshield.operator.Operator;
import com.agentshield.operator.OperatorPrincipal;
import com.agentshield.operator.OperatorService;
import com.agentshield.security.OperatorSessionFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.Set;

/**
 * Operator sign-in and sign-out (Phase L1).
 *
 * Every failure (unknown email, wrong password, disabled account, empty fields) is the same 401
 * "Invalid email or password", and an unknown email still runs one BCrypt comparison so response time does not
 * reveal whether the account exists. On success the old session (if any) is discarded and a new one is created
 * (session fixation), and the CSRF token is rotated.
 */
@Service
public class AuthService {

    public static final String INVALID_CREDENTIALS = "Invalid email or password";
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final Set<String> LOOPBACK_HOSTS = Set.of("localhost", "127.0.0.1", "::1", "[::1]", "0:0:0:0:0:0:0:1");

    private final OperatorService operators;
    private final PasswordEncoder passwordEncoder;
    private final LoginThrottle throttle;
    private final AdminAuditService adminAudit;
    private final SecurityContextRepository contextRepository;
    private final CsrfTokenRepository csrfTokenRepository;
    private final boolean allowPlainHttp;
    /** Compared against when the email is unknown, so the timing matches a real account. */
    private final String dummyHash;

    public AuthService(OperatorService operators, PasswordEncoder passwordEncoder, LoginThrottle throttle,
                       AdminAuditService adminAudit, SecurityContextRepository operatorSecurityContextRepository,
                       CsrfTokenRepository csrfTokenRepository,
                       @Value("${agentshield.session.allow-plain-http:false}") boolean allowPlainHttp) {
        this.operators = operators;
        this.passwordEncoder = passwordEncoder;
        this.throttle = throttle;
        this.adminAudit = adminAudit;
        this.contextRepository = operatorSecurityContextRepository;
        this.csrfTokenRepository = csrfTokenRepository;
        this.allowPlainHttp = allowPlainHttp;
        this.dummyHash = passwordEncoder.encode("agentshield-timing-equalizer-not-a-password");
    }

    public OperatorPrincipal login(String rawEmail, String password, HttpServletRequest request, HttpServletResponse response) {
        requireSecureTransport(request);
        String email = OperatorService.normalizeEmail(rawEmail);
        if (email.isEmpty() || email.length() > 254) {
            throw new UnauthorizedException(INVALID_CREDENTIALS);
        }
        long wait = throttle.tryAcquire(email);
        if (wait > 0) {
            adminAudit.recordAs(email, AdminAction.LOGIN_FAILED, email, "throttled");
            throw new TooManyRequestsException("Too many failed sign-in attempts. Try again in " + wait + " seconds.", wait);
        }

        Optional<Operator> operator = operators.findByEmail(email);
        boolean passwordOk = checkPassword(password, operator.map(Operator::getPasswordHash).orElse(dummyHash));
        if (operator.isEmpty() || !passwordOk || !operator.get().isActive()) {
            throttle.recordFailure(email);
            adminAudit.recordAs(email, AdminAction.LOGIN_FAILED, email, null);
            log.info("Failed sign-in attempt.");
            throw new UnauthorizedException(INVALID_CREDENTIALS);
        }

        throttle.recordSuccess(email);
        operators.recordLogin(operator.get().getId());
        OperatorPrincipal principal = OperatorPrincipal.of(operator.get());
        startSession(principal, request, response);
        adminAudit.recordAs(principal.email(), AdminAction.LOGIN_SUCCEEDED, principal.email(), "role " + principal.role());
        return principal;
    }

    public void logout(HttpServletRequest request, HttpServletResponse response) {
        HttpSession session = request.getSession(false);
        Optional<OperatorPrincipal> operator = com.agentshield.security.Actors.currentOperator();
        if (session != null) {
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
        csrfTokenRepository.saveToken(null, request, response);
        operator.ifPresent(p -> adminAudit.recordAs(p.email(), AdminAction.LOGOUT, p.email(), null));
    }

    /** Refuses sign-in over plain HTTP except on loopback hosts (or when explicitly allowed by configuration). */
    public void requireSecureTransport(HttpServletRequest request) {
        if (request.isSecure() || allowPlainHttp) {
            return;
        }
        String host = request.getServerName() == null ? "" : request.getServerName().toLowerCase();
        if (!LOOPBACK_HOSTS.contains(host) && !host.endsWith(".localhost")) {
            throw new BadRequestException("Sign-in over plain HTTP is allowed only on localhost. Use HTTPS.");
        }
    }

    private boolean checkPassword(String password, String hash) {
        // BCrypt considers only 72 bytes; anything longer can never be a valid password here (OperatorService).
        if (password == null || password.isEmpty()
                || password.getBytes(StandardCharsets.UTF_8).length > OperatorService.MAX_PASSWORD_LENGTH) {
            passwordEncoder.matches("x", dummyHash);
            return false;
        }
        return passwordEncoder.matches(password, hash);
    }

    private void startSession(OperatorPrincipal principal, HttpServletRequest request, HttpServletResponse response) {
        HttpSession old = request.getSession(false);
        if (old != null) {
            old.invalidate();
        }
        request.getSession(true);
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(OperatorSessionFilter.authenticationFor(principal));
        SecurityContextHolder.setContext(context);
        contextRepository.saveContext(context, request, response);
        CsrfToken fresh = csrfTokenRepository.generateToken(request);
        csrfTokenRepository.saveToken(fresh, request, response);
    }
}
