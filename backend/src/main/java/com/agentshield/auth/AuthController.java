package com.agentshield.auth;

import com.agentshield.adminaudit.AdminAction;
import com.agentshield.adminaudit.AdminAuditService;
import com.agentshield.auth.AuthDtos.CsrfResponse;
import com.agentshield.auth.AuthDtos.LoginRequest;
import com.agentshield.auth.AuthDtos.MeResponse;
import com.agentshield.auth.AuthDtos.SetupRequest;
import com.agentshield.auth.AuthDtos.SetupStatusResponse;
import com.agentshield.exception.BadRequestException;
import com.agentshield.operator.Operator;
import com.agentshield.operator.OperatorDtos.OperatorResponse;
import com.agentshield.security.Actors;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Operator authentication (Phase L1). login, setup, setup-status and csrf are public; me and logout need a session
 * (or the admin key). CSRF applies to every POST here, see SecurityConfig.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final SetupTokenService setupTokenService;
    private final AdminAuditService adminAudit;

    public AuthController(AuthService authService, SetupTokenService setupTokenService, AdminAuditService adminAudit) {
        this.authService = authService;
        this.setupTokenService = setupTokenService;
        this.adminAudit = adminAudit;
    }

    /** Hands the console a CSRF token (also set as the XSRF-TOKEN cookie). */
    @GetMapping("/csrf")
    public ResponseEntity<CsrfResponse> csrf(CsrfToken token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new CsrfResponse(token.getHeaderName(), token.getToken()));
    }

    @GetMapping("/setup-status")
    public SetupStatusResponse setupStatus() {
        return new SetupStatusResponse(setupTokenService.setupAvailable());
    }

    @PostMapping("/login")
    public ResponseEntity<MeResponse> login(@RequestBody(required = false) LoginRequest body,
                                            HttpServletRequest request, HttpServletResponse response) {
        LoginRequest credentials = body == null ? new LoginRequest(null, null) : body;
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(MeResponse.of(authService.login(credentials.email(), credentials.password(), request, response)));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        authService.logout(request, response);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public ResponseEntity<MeResponse> me() {
        MeResponse me = Actors.currentOperator().map(MeResponse::of).orElseGet(MeResponse::adminKey);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(me);
    }

    /** Creates the first ADMIN with the one-time token from the backend log. 404 once any operator exists. */
    @PostMapping("/setup")
    public ResponseEntity<OperatorResponse> setup(@RequestBody(required = false) SetupRequest body,
                                                  HttpServletRequest request) {
        if (!setupTokenService.setupAvailable()) {
            throw new com.agentshield.exception.ResourceNotFoundException("Not found.");
        }
        authService.requireSecureTransport(request);
        if (body == null || isBlank(body.email()) || isBlank(body.displayName()) || body.password() == null) {
            throw new BadRequestException("token, email, displayName and password are required.");
        }
        if (body.displayName().trim().length() > 100 || body.email().trim().length() > 254 || !body.email().contains("@")) {
            throw new BadRequestException("Enter a valid email (at most 254 characters) and a name of at most 100 characters.");
        }
        Operator admin = setupTokenService.complete(body.token(), body.email(), body.displayName(), body.password());
        adminAudit.recordAs(admin.getEmail(), AdminAction.SETUP_COMPLETED, admin.getEmail(), "first ADMIN created");
        return ResponseEntity.status(HttpStatus.CREATED).body(OperatorResponse.from(admin));
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
