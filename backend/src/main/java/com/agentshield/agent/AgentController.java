package com.agentshield.agent;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.dto.AgentCreateRequest;
import com.agentshield.dto.AgentCreateResponse;
import com.agentshield.dto.AgentResponse;
import com.agentshield.dto.AgentStatusUpdateRequest;
import com.agentshield.model.AgentStatus;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Administrative REST API for registering and managing AI agent identities.
 */
@RestController
@RequestMapping("/api/v1/agents")
public class AgentController {

    private final AgentService agentService;
    private final AdminAuditService adminAudit;

    @Autowired
    public AgentController(AgentService agentService, AdminAuditService adminAudit) {
        this.agentService = agentService;
        this.adminAudit = adminAudit;
    }

    /**
     * Registers an agent. The response contains the plaintext API key exactly once.
     */
    @PostMapping
    public ResponseEntity<AgentCreateResponse> registerAgent(@Valid @RequestBody AgentCreateRequest request) {
        AgentCreateResponse created = agentService.registerAgent(request);
        adminAudit.record(AdminAction.AGENT_CREATED, created.id().toString(), "name " + created.name());
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(created);
    }

    @GetMapping
    public ResponseEntity<List<AgentResponse>> listAgents() {
        return ResponseEntity.ok(agentService.listAgents());
    }

    @GetMapping("/{id}")
    public ResponseEntity<AgentResponse> getAgent(@PathVariable UUID id) {
        return ResponseEntity.ok(agentService.getAgent(id));
    }

    @PatchMapping("/{id}/status")
    public ResponseEntity<AgentResponse> updateStatus(@PathVariable UUID id,
                                                      @Valid @RequestBody AgentStatusUpdateRequest request) {
        AgentResponse updated = agentService.updateStatus(id, request.status());
        adminAudit.record(statusAction(request.status()), id.toString(), "name " + updated.name());
        return ResponseEntity.ok(updated);
    }

    /**
     * Issues a new API key and invalidates the old one. The response contains the new key exactly once.
     */
    @PostMapping("/{id}/rotate-key")
    public ResponseEntity<AgentCreateResponse> rotateApiKey(@PathVariable UUID id) {
        AgentCreateResponse rotated = agentService.rotateApiKey(id);
        // Never the key itself: only which agent was rotated.
        adminAudit.record(AdminAction.AGENT_KEY_ROTATED, id.toString(), "name " + rotated.name());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(rotated);
    }

    private static AdminAction statusAction(AgentStatus status) {
        return switch (status) {
            case SUSPENDED -> AdminAction.AGENT_SUSPENDED;
            case REVOKED -> AdminAction.AGENT_REVOKED;
            case ACTIVE -> AdminAction.AGENT_ACTIVATED;
        };
    }
}
