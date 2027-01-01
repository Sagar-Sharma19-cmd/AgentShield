package com.agentshield.policy;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.dto.PolicyActivateRequest;
import com.agentshield.dto.PolicyActivationEntry;
import com.agentshield.dto.PolicyActivationResponse;
import com.agentshield.dto.PolicyCreateRequest;
import com.agentshield.dto.PolicyRollbackRequest;
import com.agentshield.dto.PolicyStateResponse;
import com.agentshield.dto.PolicyTestResponse;
import com.agentshield.dto.PolicyTestSample;
import com.agentshield.dto.PolicyUpdateRequest;
import com.agentshield.dto.PolicyValidateRequest;
import com.agentshield.dto.PolicyValidateResponse;
import com.agentshield.dto.PolicyVersionResponse;
import com.agentshield.exception.FieldValidationException;
import com.agentshield.operator.OperatorPrincipal;
import com.agentshield.security.Actors;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Policy management API (P1). Every role may read; everything else, including validate and the dry run, needs ADMIN or the
 * admin key (see SecurityConfig). Thin: all rules live in PolicyService, PolicyParser, PolicyInvariants and
 * PolicyFourEyes. Format and examples: docs/policies.md.
 *
 * Identity: for a signed-in operator, createdBy / editedBy / activatedBy are the session's display name and id, and
 * anything typed is ignored. With the admin key the typed label is used. A signed-in operator must also send what they
 * saw (sha256, version in force); with the admin key those fields are optional, so older scripts keep working.
 */
@RestController
@RequestMapping("/api/v1/policies")
@Validated
public class PolicyController {

    private static final String DEFAULT_LABEL = "admin";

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
        return policyService.inForce(actorOrDefault(null));
    }

    /** What is in force, what a rollback would restore, and whether the four-eyes rule is on. */
    @GetMapping("/state")
    public PolicyStateResponse state() {
        return policyService.state();
    }

    /** Activations and rollbacks, newest first. */
    @GetMapping("/activations")
    public List<PolicyActivationEntry> activations(
            @RequestParam(defaultValue = "50") @Min(1) @Max(PolicyService.MAX_HISTORY) int limit) {
        return policyService.history(limit);
    }

    @GetMapping("/{version}")
    public PolicyVersionResponse get(@PathVariable int version) {
        return policyService.get(version, actorOrDefault(null));
    }

    /** Checks policy text without storing it: every error with its line, or the parsed rules and the invariants. */
    @PostMapping("/validate")
    public PolicyValidateResponse validate(@Valid @RequestBody PolicyValidateRequest request) {
        return policyService.validate(request.yaml());
    }

    /** New DRAFT. 422 with every validation error and its line number. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PolicyVersionResponse create(@Valid @RequestBody PolicyCreateRequest request) {
        PolicyVersionResponse created = policyService.createDraft(request.yaml(), request.note(),
                actorOrDefault(request.createdBy()));
        adminAudit.record(AdminAction.POLICY_DRAFT_CREATED, target(created.version()),
                "by " + created.createdBy() + ", sha256 " + created.sha256());
        return created;
    }

    /** Replace a DRAFT's YAML and note. 409 for an ACTIVE or ARCHIVED version (immutable) or a stale editor. */
    @PutMapping("/{version}")
    public PolicyVersionResponse update(@PathVariable int version, @Valid @RequestBody PolicyUpdateRequest request) {
        requireForOperator("expectedSha256", request.expectedSha256());
        requireForOperator("expectedUpdatedAt", request.expectedUpdatedAt());
        PolicyService.DraftEdit edit = policyService.updateDraft(version, request.yaml(), request.note(),
                actorOrDefault(request.editedBy()), request.expectedSha256(), request.expectedUpdatedAt());
        adminAudit.record(AdminAction.POLICY_DRAFT_EDITED, target(version), "by " + edit.draft().lastEditedBy()
                + ", sha256 " + edit.previousSha256() + " -> " + edit.draft().sha256());
        return edit.draft();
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

    /**
     * Make this version ACTIVE. 422 if it breaks an invariant (the failing cases are listed), 409 if it or the version
     * in force changed since the caller looked, 403 by the four-eyes rule.
     */
    @PostMapping("/{version}/activate")
    public PolicyActivationResponse activate(@PathVariable int version,
                                             @Valid @RequestBody PolicyActivateRequest request) {
        PolicyActor actor = actorRequired(request.activatedBy());
        requireForOperator("expectedSha256", request.expectedSha256());
        requireForOperator("expectedActiveVersion", request.expectedActiveVersion());
        PolicyActivationResponse result = policyService.activate(version, actor, request.expectedSha256(),
                request.expectedActiveVersion());
        recordSwitch(AdminAction.POLICY_ACTIVATED, result);
        return result;
    }

    /** Re-activate the previously ACTIVE version. 409 when there is none or it changed; 422 if it breaks an invariant. */
    @PostMapping("/rollback")
    public PolicyActivationResponse rollback(@Valid @RequestBody PolicyRollbackRequest request) {
        PolicyActor actor = actorRequired(request.activatedBy());
        requireForOperator("expectedActiveVersion", request.expectedActiveVersion());
        requireForOperator("expectedTargetVersion", request.expectedTargetVersion());
        PolicyActivationResponse result = policyService.rollback(actor, request.expectedActiveVersion(),
                request.expectedTargetVersion());
        recordSwitch(AdminAction.POLICY_ROLLED_BACK, result);
        return result;
    }

    /** Never the YAML: version numbers, the name and the hash only. */
    private void recordSwitch(AdminAction action, PolicyActivationResponse result) {
        adminAudit.record(action, target(result.version()), "previous " + result.previousVersion() + ", by "
                + result.activatedBy() + ", sha256 " + result.sha256());
    }

    private static String target(int version) {
        return "version " + version;
    }

    /** The signed-in operator, or (admin key) the typed label, "admin" when none was typed. */
    private static PolicyActor actorOrDefault(String typed) {
        return Actors.currentOperator().map(PolicyController::operatorActor)
                .orElseGet(() -> new PolicyActor(typed == null || typed.isBlank() ? DEFAULT_LABEL : typed, null));
    }

    /** The signed-in operator, or (admin key) the typed label, which is then required. */
    private static PolicyActor actorRequired(String typed) {
        if (Actors.currentOperator().isEmpty() && (typed == null || typed.isBlank())) {
            throw new FieldValidationException("activatedBy", "activatedBy is required");
        }
        return actorOrDefault(typed);
    }

    private static PolicyActor operatorActor(OperatorPrincipal operator) {
        return new PolicyActor(operator.displayName(), operator.id());
    }

    private static void requireForOperator(String field, Object value) {
        boolean missing = value == null || (value instanceof String text && text.isBlank());
        if (missing && Actors.currentOperator().isPresent()) {
            throw new FieldValidationException(field, field + " is required for a signed-in operator");
        }
    }
}
