package com.agentshield.operator;

import com.agentshield.exception.BadRequestException;
import com.agentshield.exception.ConflictException;
import com.agentshield.exception.ResourceNotFoundException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

/**
 * Operator accounts (Phase L1): create, change role, disable / enable. Passwords are BCrypt-hashed here and the
 * plaintext is never stored, logged or returned. An operator cannot disable or demote themselves, so the console
 * cannot lock its last signed-in admin out by accident (the admin key remains the break-glass credential).
 */
@Service
public class OperatorService {

    public static final int MIN_PASSWORD_LENGTH = 12;
    /** BCrypt only uses the first 72 bytes; longer passwords are refused rather than silently truncated. */
    public static final int MAX_PASSWORD_LENGTH = 72;

    private final OperatorRepository repository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    public OperatorService(OperatorRepository repository, PasswordEncoder passwordEncoder, Clock clock) {
        this.repository = repository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    /** Trimmed and lower-case, the only form stored and looked up. */
    public static String normalizeEmail(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    @Transactional(readOnly = true)
    public List<Operator> list() {
        return repository.findAllByOrderByCreatedAtAsc();
    }

    @Transactional(readOnly = true)
    public Operator get(UUID id) {
        return repository.findById(id).orElseThrow(() -> new ResourceNotFoundException("Operator not found."));
    }

    @Transactional(readOnly = true)
    public Optional<Operator> findByEmail(String email) {
        return repository.findByEmail(normalizeEmail(email));
    }

    @Transactional(readOnly = true)
    public boolean hasAnyOperator() {
        return repository.count() > 0;
    }

    /** Creates an ACTIVE operator. 409 when the email is taken; 400 when the password breaks the length rules. */
    @Transactional
    public Operator create(String email, String displayName, OperatorRole role, String password) {
        String normalized = normalizeEmail(email);
        validatePassword(password);
        if (repository.findByEmail(normalized).isPresent()) {
            throw new ConflictException("An operator with this email already exists.");
        }
        Operator operator = new Operator(normalized, displayName.trim(), passwordEncoder.encode(password), role,
                clock.instant());
        try {
            return repository.saveAndFlush(operator);
        } catch (DataIntegrityViolationException e) {
            throw new ConflictException("An operator with this email already exists.");
        }
    }

    /**
     * Changes role and/or status. {@code actingOperatorId} is the signed-in operator (null for the admin key); they
     * cannot disable or demote themselves (409).
     */
    @Transactional
    public Operator update(UUID id, OperatorRole role, OperatorStatus status, UUID actingOperatorId) {
        if (role == null && status == null) {
            throw new BadRequestException("Provide a role, a status, or both.");
        }
        Operator operator = repository.findById(id).orElseThrow(() -> new ResourceNotFoundException("Operator not found."));
        boolean self = id.equals(actingOperatorId);
        if (self && ((role != null && role != OperatorRole.ADMIN) || status == OperatorStatus.DISABLED)) {
            throw new ConflictException("You cannot disable or demote yourself. Ask another admin.");
        }
        if (role != null) {
            operator.setRole(role);
        }
        if (status != null) {
            operator.setStatus(status);
        }
        return repository.saveAndFlush(operator);
    }

    @Transactional
    public void recordLogin(UUID id) {
        repository.findById(id).ifPresent(o -> {
            o.setLastLoginAt(clock.instant());
            repository.save(o);
        });
    }

    public static void validatePassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new BadRequestException("The password must be at least " + MIN_PASSWORD_LENGTH + " characters.");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_LENGTH) {
            throw new BadRequestException("The password must be at most " + MAX_PASSWORD_LENGTH + " bytes.");
        }
    }
}
