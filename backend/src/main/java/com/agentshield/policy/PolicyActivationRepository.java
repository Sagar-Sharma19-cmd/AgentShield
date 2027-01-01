package com.agentshield.policy;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PolicyActivationRepository extends JpaRepository<PolicyActivation, UUID> {

    /** The latest activation or rollback that made {@code toVersion} ACTIVE; its from_version is the previous one. */
    Optional<PolicyActivation> findFirstByToVersionOrderByActivatedAtDesc(int toVersion);

    List<PolicyActivation> findAllByOrderByActivatedAtDesc(Pageable page);
}
