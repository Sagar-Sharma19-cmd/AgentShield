package com.agentshield.adminaudit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AdminAuditRepository extends JpaRepository<AdminAuditEntry, Long> {

    /** The chain head: the row the next entry links to. */
    Optional<AdminAuditEntry> findTopByOrderByIdDesc();

    Page<AdminAuditEntry> findAllByOrderByIdDesc(Pageable pageable);

    /** Chain order, one page at a time, for verification. */
    List<AdminAuditEntry> findByIdGreaterThanOrderByIdAsc(Long afterId, Pageable pageable);
}
