package com.agentshield.auth;

import com.agentshield.operator.Operator;
import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.EnumMap;
import java.util.Map;
import java.util.Objects;

import jakarta.servlet.http.Cookie;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Creates operators and signs them in through the real POST /api/v1/auth/login. Test-only passwords. */
public final class OperatorTestSupport {

    public static final String PASSWORD = "correct-horse-battery-staple";

    private final MockMvc mockMvc;
    private final OperatorRepository operators;
    private final PasswordEncoder encoder;
    /** One BCrypt hash reused for every test operator, so tests do not pay strength-12 hashing per operator. */
    private static String cachedHash;

    public OperatorTestSupport(MockMvc mockMvc, OperatorRepository operators, PasswordEncoder encoder) {
        this.mockMvc = mockMvc;
        this.operators = operators;
        this.encoder = encoder;
    }

    private synchronized String hash() {
        if (cachedHash == null) {
            cachedHash = encoder.encode(PASSWORD);
        }
        return cachedHash;
    }

    public Operator create(String email, String displayName, OperatorRole role) {
        return operators.saveAndFlush(new Operator(email, displayName, hash(), role, java.time.Instant.now()));
    }

    /**
     * What the browser console sends: the XSRF-TOKEN cookie and the same value in X-XSRF-TOKEN (double submit).
     * Used instead of spring-security-test's csrf(), which swaps in a session-based token repository and would
     * not exercise the real cookie repository.
     */
    public static RequestPostProcessor xsrf() {
        return xsrfPair("test-xsrf-token", "test-xsrf-token");
    }

    /** Cookie and header that do not match: must be refused. */
    public static RequestPostProcessor xsrfMismatch() {
        return xsrfPair("test-xsrf-token", "a-different-token");
    }

    private static RequestPostProcessor xsrfPair(String cookieValue, String headerValue) {
        return request -> {
            Cookie[] existing = request.getCookies() == null ? new Cookie[0] : request.getCookies();
            Cookie[] cookies = java.util.Arrays.copyOf(existing, existing.length + 1);
            cookies[existing.length] = new Cookie("XSRF-TOKEN", cookieValue);
            request.setCookies(cookies);
            request.addHeader("X-XSRF-TOKEN", headerValue);
            return request;
        };
    }

    public static String loginBody(String email, String password) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}";
    }

    public MockHttpSession login(String email) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/login").with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON).content(loginBody(email, PASSWORD)))
                .andExpect(status().isOk())
                .andReturn();
        return (MockHttpSession) Objects.requireNonNull(result.getRequest().getSession(false));
    }

    /** One signed-in session per role: admin@, reviewer@, viewer@example.test. */
    public Map<OperatorRole, MockHttpSession> sessionsForAllRoles() throws Exception {
        Map<OperatorRole, MockHttpSession> sessions = new EnumMap<>(OperatorRole.class);
        for (OperatorRole role : OperatorRole.values()) {
            String email = role.name().toLowerCase() + "@example.test";
            create(email, "Test " + role.name().toLowerCase(), role);
            sessions.put(role, login(email));
        }
        return sessions;
    }
}
