package com.agentshield.auth;

import com.agentshield.adminaudit.AdminAuditRepository;
import com.agentshield.config.MutableClock;
import com.agentshield.config.MutableClockConfig;
import com.agentshield.operator.Operator;
import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import com.agentshield.operator.OperatorStatus;
import com.agentshield.security.AdminApiKeyAuthenticationFilter;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import static com.agentshield.auth.OperatorTestSupport.PASSWORD;
import static com.agentshield.auth.OperatorTestSupport.loginBody;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static com.agentshield.auth.OperatorTestSupport.xsrf;
import static com.agentshield.auth.OperatorTestSupport.xsrfMismatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Phase L1: operator login, logout, throttling, CSRF and session handling, and the admin key alongside them. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClockConfig.class)
class AuthIntegrationTest {

    private static final String TOOL_BODY = "{\"name\":\"%s\",\"toolType\":\"FILESYSTEM\"}";

    @Autowired private MockMvc mockMvc;
    @Autowired private OperatorRepository operatorRepository;
    @Autowired private AdminAuditRepository adminAuditRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private MutableClock clock;
    @Autowired private JdbcTemplate jdbc;

    @Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;

    private OperatorTestSupport support;

    @BeforeEach
    void setUp() {
        operatorRepository.deleteAll();
        support = new OperatorTestSupport(mockMvc, operatorRepository, passwordEncoder);
    }

    /** A unique email per test, so the in-memory throttle never carries over between tests. */
    private static String uniqueEmail() {
        return "op-" + UUID.randomUUID() + "@example.test";
    }

    private org.springframework.test.web.servlet.ResultActions login(String email, String password) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/login").with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(loginBody(email, password)));
    }

    // ---------- Login ----------

    @Test
    @DisplayName("Login OK: returns id/email/displayName/role, starts a session, sets last_login_at, never returns a hash")
    void loginSucceeds() throws Exception {
        String email = uniqueEmail();
        Operator op = support.create(email, "Asha Rao", OperatorRole.REVIEWER);

        MvcResult result = login(email.toUpperCase(), PASSWORD)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(op.getId().toString()))
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.displayName").value("Asha Rao"))
                .andExpect(jsonPath("$.role").value("REVIEWER"))
                .andExpect(jsonPath("$.breakGlass").value(false))
                .andExpect(jsonPath("$.password").doesNotExist())
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertFalse(body.contains(op.getPasswordHash()));
        assertFalse(body.contains(PASSWORD));
        MockHttpSession session = (MockHttpSession) result.getRequest().getSession(false);
        assertNotNull(session);
        assertNotNull(operatorRepository.findById(op.getId()).orElseThrow().getLastLoginAt());

        mockMvc.perform(get("/api/v1/auth/me").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.role").value("REVIEWER"));
    }

    @Test
    @DisplayName("Every login failure is the same 401 'Invalid email or password'")
    void loginFailuresAreGeneric() throws Exception {
        String email = uniqueEmail();
        Operator disabled = support.create(uniqueEmail(), "Disabled", OperatorRole.ADMIN);
        disabled.setStatus(OperatorStatus.DISABLED);
        operatorRepository.saveAndFlush(disabled);
        support.create(email, "Real", OperatorRole.ADMIN);

        List<String> bodies = List.of(
                loginBody(email, "wrong-password-123"),                 // wrong password
                loginBody(uniqueEmail(), PASSWORD),                     // unknown email
                loginBody(disabled.getEmail(), PASSWORD),               // disabled account, right password
                loginBody(email, ""),                                   // empty password
                loginBody("", PASSWORD),                                // empty email
                loginBody(email, "x".repeat(100)),                      // longer than BCrypt's 72 bytes
                "{}");
        for (String body : bodies) {
            mockMvc.perform(post("/api/v1/auth/login").with(xsrf()).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.message").value("Invalid email or password"))
                    .andExpect(jsonPath("$.fieldErrors").isEmpty());
        }
    }

    @Test
    @DisplayName("Login failure is audited with the email only, never the password")
    void loginFailureAudited() throws Exception {
        String email = uniqueEmail();
        login(email, "secret-guess-123456").andExpect(status().isUnauthorized());

        var rows = jdbc.queryForList("SELECT actor, action, target, detail FROM admin_audit_log WHERE actor = ?", email);
        assertEquals(1, rows.size());
        assertEquals("LOGIN_FAILED", rows.get(0).get("ACTION"));
        rows.get(0).values().forEach(v -> assertFalse(String.valueOf(v).contains("secret-guess")));
    }

    // ---------- Throttling ----------

    @Test
    @DisplayName("After 5 failures in 15 min, further attempts wait 30 s (429 + Retry-After), even with the right password")
    void throttlesAfterFiveFailures() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Throttled", OperatorRole.VIEWER);

        for (int i = 0; i < 5; i++) {
            login(email, "wrong-password-" + i).andExpect(status().isUnauthorized());
            clock.advance(Duration.ofSeconds(1));
        }
        login(email, "wrong-password-x")
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.message", containsString("Try again in")));
        // The correct password is not even checked while throttled.
        login(email, PASSWORD).andExpect(status().isTooManyRequests());

        clock.advance(Duration.ofSeconds(31));
        login(email, "still-wrong-password").andExpect(status().isUnauthorized());
        login(email, PASSWORD).andExpect(status().isTooManyRequests());

        clock.advance(Duration.ofSeconds(31));
        login(email, PASSWORD).andExpect(status().isOk());
        // Success clears the record.
        login(email, "wrong-again-password").andExpect(status().isUnauthorized());
        login(email, PASSWORD).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Failures older than 15 minutes do not count toward the throttle")
    void throttleWindowExpires() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Window", OperatorRole.VIEWER);
        for (int i = 0; i < 5; i++) {
            login(email, "wrong-password-" + i).andExpect(status().isUnauthorized());
        }
        clock.advance(Duration.ofMinutes(16));
        login(email, PASSWORD).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Unknown emails are throttled exactly like real ones (no account enumeration)")
    void unknownEmailThrottledToo() throws Exception {
        String email = uniqueEmail();
        for (int i = 0; i < 5; i++) {
            login(email, "wrong-password-" + i).andExpect(status().isUnauthorized());
        }
        login(email, "wrong-password-x").andExpect(status().isTooManyRequests());
    }

    // ---------- Logout and session lifecycle ----------

    @Test
    @DisplayName("Logout invalidates the session (me -> 401) and is audited")
    void logout() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Leaving", OperatorRole.VIEWER);
        MockHttpSession session = support.login(email);

        mockMvc.perform(get("/api/v1/auth/me").session(session)).andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/auth/logout").session(session).with(xsrf())).andExpect(status().isNoContent());
        assertTrue(session.isInvalid());
        mockMvc.perform(get("/api/v1/auth/me").session(session)).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/agents").session(session)).andExpect(status().isUnauthorized());

        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM admin_audit_log WHERE actor = ? AND action = 'LOGOUT'", Integer.class, email));
    }

    @Test
    @DisplayName("No session and no key -> 401 on me and on console endpoints")
    void unauthenticated() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/agents")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/operators")).andExpect(status().isUnauthorized());
        // Without a session, an unsafe request is not CSRF-checked: it is a plain 401, as before Phase L1.
        mockMvc.perform(post("/api/v1/tools").contentType(MediaType.APPLICATION_JSON).content(TOOL_BODY.formatted("t")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Login replaces any existing session (session fixation)")
    void loginRotatesSession() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Fixation", OperatorRole.VIEWER);
        MockHttpSession planted = new MockHttpSession();
        MvcResult result = mockMvc.perform(post("/api/v1/auth/login").session(planted).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content(loginBody(email, PASSWORD)))
                .andExpect(status().isOk()).andReturn();
        assertTrue(planted.isInvalid());
        assertNotEquals(planted.getId(), result.getRequest().getSession(false).getId());
    }

    @Test
    @DisplayName("Disabling an operator ends their session on the next request")
    void disabledMidSession() throws Exception {
        String email = uniqueEmail();
        Operator op = support.create(email, "Soon disabled", OperatorRole.ADMIN);
        MockHttpSession session = support.login(email);
        mockMvc.perform(get("/api/v1/agents").session(session)).andExpect(status().isOk());

        op.setStatus(OperatorStatus.DISABLED);
        operatorRepository.saveAndFlush(op);

        mockMvc.perform(get("/api/v1/agents").session(session)).andExpect(status().isUnauthorized());
        assertTrue(session.isInvalid());
    }

    @Test
    @DisplayName("A role change applies to the operator's next request")
    void roleChangeMidSession() throws Exception {
        String email = uniqueEmail();
        Operator op = support.create(email, "Demoted", OperatorRole.ADMIN);
        MockHttpSession session = support.login(email);

        op.setRole(OperatorRole.VIEWER);
        operatorRepository.saveAndFlush(op);

        mockMvc.perform(post("/api/v1/tools").session(session).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content(TOOL_BODY.formatted("demoted-" + UUID.randomUUID())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Your role does not allow this action."));
        mockMvc.perform(get("/api/v1/auth/me").session(session)).andExpect(jsonPath("$.role").value("VIEWER"));
    }

    // ---------- CSRF ----------

    @Test
    @DisplayName("CSRF: login without a token -> 403; session POST without a token -> 403; with a token -> allowed")
    void csrfRequired() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Csrf", OperatorRole.ADMIN);

        mockMvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(loginBody(email, PASSWORD)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message", containsString("CSRF")));

        MockHttpSession session = support.login(email);
        String tool = TOOL_BODY.formatted("csrf-" + UUID.randomUUID());
        mockMvc.perform(post("/api/v1/tools").session(session).contentType(MediaType.APPLICATION_JSON).content(tool))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/tools").session(session).with(xsrfMismatch())
                        .contentType(MediaType.APPLICATION_JSON).content(tool))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/auth/logout").session(session)).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/tools").session(session).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content(tool))
                .andExpect(status().isCreated());
    }

    @Test
    @DisplayName("CSRF cookie-to-header flow: GET /auth/csrf sets XSRF-TOKEN; echoing it in X-XSRF-TOKEN is accepted")
    void csrfCookieToHeader() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Cookie", OperatorRole.VIEWER);

        MvcResult csrfResult = mockMvc.perform(get("/api/v1/auth/csrf"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.headerName").value("X-XSRF-TOKEN"))
                .andReturn();
        Cookie cookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
        assertNotNull(cookie);
        assertFalse(cookie.isHttpOnly(), "the console script must be able to read the token");

        MvcResult loginResult = mockMvc.perform(post("/api/v1/auth/login").cookie(cookie).header("X-XSRF-TOKEN", cookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content(loginBody(email, PASSWORD)))
                .andExpect(status().isOk()).andReturn();
        // The token is rotated on login.
        Cookie rotated = loginResult.getResponse().getCookie("XSRF-TOKEN");
        assertNotNull(rotated);
        assertNotEquals(cookie.getValue(), rotated.getValue());

        MockHttpSession session = (MockHttpSession) loginResult.getRequest().getSession(false);
        // A header that does not match the cookie is refused; the matching pair is accepted.
        mockMvc.perform(post("/api/v1/auth/logout").session(session).cookie(rotated).header("X-XSRF-TOKEN", cookie.getValue()))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/auth/logout").session(session).cookie(rotated).header("X-XSRF-TOKEN", rotated.getValue()))
                .andExpect(status().isNoContent());
    }

    // ---------- Admin key (break-glass) ----------

    @Test
    @DisplayName("Admin key works exactly as before: no session, no CSRF, no cookies, ROLE_ADMIN on every endpoint")
    void adminKeyUnchanged() throws Exception {
        // The real-server check (no Set-Cookie at all) is SessionCookieIntegrationTest.adminKeySetsNoCookies.
        mockMvc.perform(get("/api/v1/agents").header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("Set-Cookie"));

        mockMvc.perform(post("/api/v1/tools").header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)
                        .contentType(MediaType.APPLICATION_JSON).content(TOOL_BODY.formatted("key-" + UUID.randomUUID())))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist("Set-Cookie"));
        mockMvc.perform(get("/api/v1/operators").header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/auth/me").header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey))
                .andExpect(jsonPath("$.breakGlass").value(true))
                .andExpect(jsonPath("$.role").value("ADMIN"));
    }

    @Test
    @DisplayName("A wrong admin key is 401 even when a valid session cookie is also sent")
    void wrongKeyNeverFallsBackToSession() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Both", OperatorRole.ADMIN);
        MockHttpSession session = support.login(email);
        mockMvc.perform(get("/api/v1/agents").session(session).header(AdminApiKeyAuthenticationFilter.HEADER, "wrong-key"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Sign-in over plain HTTP is refused on a non-localhost host")
    void plainHttpOnlyOnLocalhost() throws Exception {
        String email = uniqueEmail();
        support.create(email, "Remote", OperatorRole.VIEWER);
        mockMvc.perform(post("/api/v1/auth/login").with(xsrf()).with(r -> {
                            r.setServerName("console.example.com");
                            return r;
                        })
                        .contentType(MediaType.APPLICATION_JSON).content(loginBody(email, PASSWORD)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", containsString("localhost")));
        mockMvc.perform(post("/api/v1/auth/login").with(xsrf()).secure(true).with(r -> {
                            r.setServerName("console.example.com");
                            return r;
                        })
                        .contentType(MediaType.APPLICATION_JSON).content(loginBody(email, PASSWORD)))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Operator management: create (no hash returned), list, self-demotion and self-disable refused")
    void operatorManagement() throws Exception {
        String adminEmail = uniqueEmail();
        Operator admin = support.create(adminEmail, "Head admin", OperatorRole.ADMIN);
        MockHttpSession session = support.login(adminEmail);
        String newEmail = uniqueEmail();

        MvcResult created = mockMvc.perform(post("/api/v1/operators").session(session).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + newEmail.toUpperCase() + "\",\"displayName\":\"New reviewer\","
                                + "\"role\":\"REVIEWER\",\"password\":\"a-long-initial-password\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value(newEmail))
                .andExpect(jsonPath("$.role").value("REVIEWER"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();
        assertFalse(created.getResponse().getContentAsString().contains("a-long-initial-password"));
        String newId = com.jayway.jsonpath.JsonPath.read(created.getResponse().getContentAsString(), "$.id");

        // Duplicate email -> 409; short password -> 400
        mockMvc.perform(post("/api/v1/operators").session(session).with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + newEmail + "\",\"displayName\":\"Dup\",\"role\":\"VIEWER\",\"password\":\"a-long-initial-password\"}"))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/v1/operators").session(session).with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + uniqueEmail() + "\",\"displayName\":\"Short\",\"role\":\"VIEWER\",\"password\":\"short\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.password").exists());

        mockMvc.perform(get("/api/v1/operators").session(session))
                .andExpect(status().isOk())
                .andExpect(content -> assertFalse(content.getResponse().getContentAsString().contains("$2a$")));

        mockMvc.perform(patch("/api/v1/operators/{id}", newId).session(session).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("VIEWER"));
        mockMvc.perform(patch("/api/v1/operators/{id}", newId).session(session).with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"DISABLED\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DISABLED"));
        login(newEmail, "a-long-initial-password").andExpect(status().isUnauthorized());

        for (String body : List.of("{\"role\":\"VIEWER\"}", "{\"role\":\"REVIEWER\"}", "{\"status\":\"DISABLED\"}")) {
            mockMvc.perform(patch("/api/v1/operators/{id}", admin.getId()).session(session).with(xsrf())
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message", containsString("yourself")));
        }
        assertEquals(OperatorRole.ADMIN, operatorRepository.findById(admin.getId()).orElseThrow().getRole());
        mockMvc.perform(get("/api/v1/operators").session(session))
                .andExpect(content -> assertTrue(content.getResponse().getContentAsString().contains(newEmail)));
        assertTrue(adminAuditRepository.count() > 0);
        mockMvc.perform(get("/api/v1/operators").session(session))
                .andExpect(content -> org.hamcrest.MatcherAssert.assertThat(
                        content.getResponse().getContentAsString(), not(containsString("password"))));
    }
}
