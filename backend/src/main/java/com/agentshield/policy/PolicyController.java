package com.agentshield.policy;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.dto.PolicyActivateRequest;
import com.agentshield.dto.PolicyActivationResponse;
import com.agentshield.dto.PolicyCreateRequest;
import com.agentshield.dto.PolicyTestResponse;
import com.agentshield.dto.PolicyTestSample;
import com.agentshield.dto.PolicyUpdateRequest;
import com.agentshield.dto.PolicyVersionResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Policy management API (P1), admin API key only (see SecurityConfig). Thin: all rules live in PolicyService,
 * PolicyParser and PolicyInvariants. Format and examples: docs/policies.md.
 */
@RestController
@RequestMapping("/api/v1/policies")
@Validated
public class PolicyController {

    private final PolicyService policyService;
    private final AdminAuditService adminAudit;

    public PolicyController(PolicyService policyService, AdminAuditService adminAudit) {
        this.policyService = policyService;
        this.adminAudit = adminAudit;
    }

    /** All versions, newest first, without the YAML. */
    @GetMapping
    public List<PolicyVersionResponse> list() {
        return policyService.list();
    }

    /** The policy the gateway enforces now (version 0 = the bundled fail-safe default). */
    @GetMapping("/active")
    public PolicyVersionResponse active() {
        return policyService.inForce();
    }

    @GetMapping("/{version}")
    public PolicyVersionResponse get(@PathVariable int version) {
        return policyService.get(version);
    }

    /** New DRAFT. 422 with every validation error and its line number. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PolicyVersionResponse create(@Valid @RequestBody PolicyCreateRequest request) {
        return policyService.createDraft(request.yaml(), request.note(), request.createdBy());
    }

    /** Replace a DRAFT's YAML and note. 409 for an ACTIVE or ARCHIVED version (immutable). */
    @PutMapping("/{version}")
    public PolicyVersionResponse update(@PathVariable int version, @Valid @RequestBody PolicyUpdateRequest request) {
        return policyService.updateDraft(version, request.yaml(), request.note());
    }

    /** Dry run of 1-50 sample requests against this version and the active one, plus the invariants. */
    @PostMapping("/{version}/test")
    public PolicyTestResponse test(@PathVariable int version,
                                   @RequestBody
                                   @NotNull(message = "a list of sample requests is required")
                                   @Size(min = 1, max = PolicyService.MAX_TEST_SAMPLES,
                                           message = "between 1 and " + PolicyService.MAX_TEST_SAMPLES + " samples")
                                   List<@Valid @NotNull PolicyTestSample> samples) {
        return policyService.test(version, samples);
    }

    /** Make this version ACTIVE. 422 if it breaks an invariant (the failing cases are listed). */
    @PostMapping("/{version}/activate")
    public PolicyActivationResponse activate(@PathVariable int version,
                                             @Valid @RequestBody PolicyActivateRequest request) {
        PolicyActivationResponse result = policyService.activate(version, request.activatedBy());
        adminAudit.record(AdminAction.POLICY_ACTIVATED, "version " + result.version(),
                "previous " + result.previousVersion() + ", label " + request.activatedBy());
        return result;
    }

    /** Re-activate the previously ACTIVE version. 409 when there is none; 422 if it breaks an invariant. */
    @PostMapping("/rollback")
    public PolicyActivationResponse rollback(@Valid @RequestBody PolicyActivateRequest request) {
        PolicyActivationResponse result = policyService.rollback(request.activatedBy());
        adminAudit.record(AdminAction.POLICY_ROLLED_BACK, "version " + result.version(),
                "previous " + result.previousVersion() + ", label " + request.activatedBy());
        return result;
    }
}
