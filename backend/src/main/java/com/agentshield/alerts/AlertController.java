package com.agentshield.alerts;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Settings > Alerts (ADMIN only, see SecurityConfig). Read and test only: credentials are set on the server. */
@RestController
@RequestMapping("/api/v1/alerts")
public class AlertController {

    private final AlertService alerts;
    private final AdminAuditService adminAudit;

    public AlertController(AlertService alerts, AdminAuditService adminAudit) {
        this.alerts = alerts;
        this.adminAudit = adminAudit;
    }

    @GetMapping
    public List<AlertChannelStatus> status() {
        return alerts.status();
    }

    /** 200 with {@code delivered} true or false; 409 when the channel is off; 429 when tested too often. */
    @PostMapping("/{id}/test")
    public AlertTestResult test(@PathVariable String id) {
        AlertTestResult result = alerts.test(id);
        adminAudit.record(AdminAction.ALERT_TEST_SENT, result.id(), result.delivered() ? "delivered" : "failed");
        return result;
    }
}
