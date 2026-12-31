package com.agentshield.operator;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.operator.OperatorDtos.CreateOperatorRequest;
import com.agentshield.operator.OperatorDtos.OperatorResponse;
import com.agentshield.operator.OperatorDtos.UpdateOperatorRequest;
import com.agentshield.security.Actors;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Operator management (ADMIN only, see SecurityConfig). */
@RestController
@RequestMapping("/api/v1/operators")
public class OperatorController {

    private final OperatorService service;
    private final AdminAuditService adminAudit;

    public OperatorController(OperatorService service, AdminAuditService adminAudit) {
        this.service = service;
        this.adminAudit = adminAudit;
    }

    @GetMapping
    public List<OperatorResponse> list() {
        return service.list().stream().map(OperatorResponse::from).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public OperatorResponse create(@Valid @RequestBody CreateOperatorRequest request) {
        Operator created = service.create(request.email(), request.displayName(), request.role(), request.password());
        adminAudit.record(AdminAction.OPERATOR_CREATED, created.getEmail(), "role " + created.getRole());
        return OperatorResponse.from(created);
    }

    @PatchMapping("/{id}")
    public OperatorResponse update(@PathVariable UUID id, @RequestBody UpdateOperatorRequest request) {
        UUID acting = Actors.currentOperator().map(OperatorPrincipal::id).orElse(null);
        Operator before = service.get(id);
        OperatorRole fromRole = before.getRole();
        OperatorStatus fromStatus = before.getStatus();
        Operator updated = service.update(id, request.role(), request.status(), acting);
        // Recorded only after the change is saved, and only for what actually changed.
        if (updated.getRole() != fromRole) {
            adminAudit.record(AdminAction.OPERATOR_ROLE_CHANGED, updated.getEmail(), "role " + fromRole + " -> " + updated.getRole());
        }
        if (updated.getStatus() != fromStatus) {
            adminAudit.record(updated.getStatus() == OperatorStatus.DISABLED ? AdminAction.OPERATOR_DISABLED
                    : AdminAction.OPERATOR_ENABLED, updated.getEmail(), null);
        }
        return OperatorResponse.from(updated);
    }
}
