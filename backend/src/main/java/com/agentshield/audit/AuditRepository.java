package com.agentshield.audit;

import com.agentshield.model.AuthorizationResult;
import com.agentshield.model.DecisionType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Spring Data JPA repository for AuditLog persistence.
 *
 * JpaSpecificationExecutor backs the Audit Read API's list endpoint, which combines
 * several optional filters (agentId, decision, authorizationResult, timestamp range) —
 * see AuditLogSpecifications. This avoids a combinatorial explosion of derived
 * findByXAndYAndZ... method names for filters that may or may not be present.
 */
@Repository
public interface AuditRepository extends JpaRepository<AuditLog, UUID>, JpaSpecificationExecutor<AuditLog> {

    List<AuditLog> findByAgentId(String agentId);

    List<AuditLog> findBySessionId(String sessionId);

    List<AuditLog> findByDecision(DecisionType decision);

    List<AuditLog> findByAuthorizationResult(AuthorizationResult authorizationResult);

    /**
     * One audit row is written per gateway request — see GatewayService.evaluateRequest. An approval-claim row
     * has its own request id (V14), so this stays a single-row lookup.
     */
    Optional<AuditLog> findByRequestId(UUID requestId);

    List<AuditLog> findByRequestIdIn(Collection<UUID> requestIds);

    /**
     * The 10 most recent audit rows for one session, scoped to one verified agent (newest first).
     * Served by idx_audit_logs_session_agent_timestamp (V7). Used by TrajectoryService. Approval-claim rows (V14)
     * are left out: a claim repeats a request that is already in the history, so counting it would add a second
     * event for one operation.
     */
    List<AuditLog> findTop10BySessionIdAndRegisteredAgentIdAndClaimedRequestIdIsNullOrderByTimestampDesc(String sessionId, UUID registeredAgentId);
}
