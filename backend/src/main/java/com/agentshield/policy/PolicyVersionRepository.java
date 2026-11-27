package com.agentshield.policy;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PolicyVersionRepository extends JpaRepository<PolicyVersion, UUID> {

    Optional<PolicyVersion> findByVersion(int version);

    List<PolicyVersion> findByStatus(PolicyStatus status);

    List<PolicyVersion> findAllByOrderByVersionDesc();

    @Query("SELECT COALESCE(MAX(p.version), 0) FROM PolicyVersion p")
    int maxVersion();

    /** Row-locks the version being changed, so concurrent edits/activations of one version serialise. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM PolicyVersion p WHERE p.version = :version")
    Optional<PolicyVersion> lockByVersion(int version);
}
