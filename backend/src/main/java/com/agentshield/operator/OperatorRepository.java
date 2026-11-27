package com.agentshield.operator;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface OperatorRepository extends JpaRepository<Operator, UUID> {

    /** {@code email} must already be normalized (trimmed, lower-case). */
    Optional<Operator> findByEmail(String email);

    List<Operator> findAllByOrderByCreatedAtAsc();
}
