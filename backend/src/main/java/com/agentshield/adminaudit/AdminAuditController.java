package com.agentshield.adminaudit;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;

/** Read-only admin audit log, newest first (ADMIN only, see SecurityConfig). */
@RestController
@RequestMapping("/api/v1/admin-audit")
@Validated
public class AdminAuditController {

    private final AdminAuditRepository repository;
    private final AdminAuditService service;

    public AdminAuditController(AdminAuditRepository repository, AdminAuditService service) {
        this.repository = repository;
        this.service = service;
    }

    @GetMapping
    public AdminAuditPage list(@RequestParam(defaultValue = "0") @Min(0) int page,
                               @RequestParam(defaultValue = "50") @Min(1) @Max(200) int size,
                               @RequestParam(defaultValue = "false") boolean verify) {
        Page<AdminAuditEntry> result = repository.findAllByOrderByIdDesc(PageRequest.of(page, size));
        return new AdminAuditPage(
                result.getContent().stream().map(Row::from).toList(),
                result.getNumber(), result.getSize(), result.getTotalElements(), result.getTotalPages(),
                verify ? service.verify() : null);
    }

    public record Row(long id, Instant at, String actor, String action, String target, String detail,
                      String prevHash, String hash) {
        static Row from(AdminAuditEntry e) {
            return new Row(e.getId(), e.getAt(), e.getActor(), e.getAction(), e.getTarget(), e.getDetail(),
                    e.getPrevHash(), e.getHash());
        }
    }

    /** {@code verification} is present only when {@code verify=true} was requested. */
    public record AdminAuditPage(List<Row> items, int page, int size, long totalElements, int totalPages,
                                 ChainVerification verification) {
    }
}
