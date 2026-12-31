package com.agentshield.auth;

import com.agentshield.exception.ResourceNotFoundException;
import com.agentshield.exception.UnauthorizedException;
import com.agentshield.operator.Operator;
import com.agentshield.operator.OperatorRole;
import com.agentshield.operator.OperatorService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Optional;

/**
 * First-admin setup (Phase L1). When the backend starts and the operators table is empty, it generates a random
 * one-time setup token (256 bits) and writes it ONCE to the log at WARN. Only its SHA-256 is kept, in memory; the
 * token is never stored in plain text or in the database. {@code POST /api/v1/auth/setup} with that token creates
 * the first ADMIN. After that (or whenever any operator exists) setup is a 404 for the life of the process, and a
 * restart issues a new token only if the table is empty again.
 */
@Service
public class SetupTokenService {

    private static final Logger log = LoggerFactory.getLogger(SetupTokenService.class);
    private static final int TOKEN_BYTES = 32;

    private final OperatorService operators;
    private final SecureRandom random = new SecureRandom();
    private byte[] tokenHash;
    private boolean completed;

    public SetupTokenService(OperatorService operators) {
        this.operators = operators;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onApplicationReady() {
        issueIfNoOperators().ifPresent(token -> log.warn("""

                ==================================================================
                AgentShield has no operator accounts yet.
                One-time setup token (valid until the first admin is created):

                    {}

                Open the console at /setup and paste it, or:
                  curl -X POST <backend>/api/v1/auth/setup ... (see docs/operator-login.md)
                ==================================================================""", token));
    }

    /**
     * Generates a fresh token when no operator exists and setup has not completed in this process.
     * Returns the plaintext once (for the log); only its hash is retained.
     */
    public synchronized Optional<String> issueIfNoOperators() {
        if (completed || operators.hasAnyOperator()) {
            return Optional.empty();
        }
        byte[] raw = new byte[TOKEN_BYTES];
        random.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        tokenHash = sha256(token);
        return Optional.of(token);
    }

    /** True while a first admin can still be created. */
    public synchronized boolean setupAvailable() {
        return !completed && tokenHash != null && !operators.hasAnyOperator();
    }

    /**
     * Creates the first ADMIN. 404 when setup is not available; 401 for a wrong token. Synchronized, so two
     * concurrent setups cannot both succeed.
     */
    public synchronized Operator complete(String token, String email, String displayName, String password) {
        if (!setupAvailable()) {
            throw new ResourceNotFoundException("Not found.");
        }
        if (token == null || !MessageDigest.isEqual(tokenHash, sha256(token.trim()))) {
            throw new UnauthorizedException("Invalid setup token.");
        }
        Operator admin = operators.create(email, displayName, OperatorRole.ADMIN, password);
        completed = true;
        tokenHash = null;
        log.info("First admin operator created; setup is now closed.");
        return admin;
    }

    private static byte[] sha256(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }
}
