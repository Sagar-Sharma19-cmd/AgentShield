package com.agentshield.permission;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.dto.PermissionCreateRequest;
import com.agentshield.dto.PermissionResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Administrative REST API for granting and revoking agent-tool permissions.
 */
@RestController
@RequestMapping("/api/v1/permissions")
public class PermissionController {

    private final PermissionService permissionService;

    private final AdminAuditService adminAudit;

    @Autowired
    public PermissionController(PermissionService permissionService, AdminAuditService adminAudit) {
        this.permissionService = permissionService;
        this.adminAudit = adminAudit;
    }

    @PostMapping
    public ResponseEntity<PermissionResponse> grantPermission(@Valid @RequestBody PermissionCreateRequest request) {
        PermissionResponse granted = permissionService.grantPermission(request);
        adminAudit.record(AdminAction.GRANT_CREATED, granted.id().toString(), "agent " + granted.agentName()
                + ", tool " + granted.toolName() + ", actions " + granted.allowedActions() + ", enabled " + granted.enabled());
        return ResponseEntity.status(HttpStatus.CREATED).body(granted);
    }

    @GetMapping("/agent/{agentId}")
    public ResponseEntity<List<PermissionResponse>> getPermissionsForAgent(@PathVariable UUID agentId) {
        return ResponseEntity.ok(permissionService.getPermissionsForAgent(agentId));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> revokePermission(@PathVariable UUID id) {
        permissionService.revokePermission(id);
        adminAudit.record(AdminAction.GRANT_REVOKED, id.toString(), null);
        return ResponseEntity.noContent().build();
    }
}
