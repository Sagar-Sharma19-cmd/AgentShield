package com.agentshield.auth;

import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.web.ServerProperties;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Cookie attributes as a real browser would see them (embedded Tomcat, not MockMvc): the session cookie is HttpOnly
 * and SameSite=Strict, and on http://localhost it is not Secure. The idle timeout is 30 minutes.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class SessionCookieIntegrationTest {

    @LocalServerPort private int port;
    @org.springframework.beans.factory.annotation.Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;
    @Autowired private OperatorRepository operatorRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private ServerProperties serverProperties;

    private final HttpClient http = HttpClient.newHttpClient();

    private static String cookieValue(List<String> setCookies, String name) {
        return setCookies.stream().filter(c -> c.startsWith(name + "=")).findFirst()
                .map(c -> c.substring(name.length() + 1, c.indexOf(';') < 0 ? c.length() : c.indexOf(';')))
                .orElse(null);
    }

    @Test
    @DisplayName("Admin key (scripts): no session and no cookies at all, on GET and POST, exactly as before Phase L1")
    void adminKeySetsNoCookies() throws Exception {
        String base = "http://localhost:" + port;
        HttpResponse<String> list = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/agents"))
                .header("X-Admin-API-Key", adminApiKey).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, list.statusCode());
        assertTrue(list.headers().allValues("Set-Cookie").isEmpty(), list.headers().allValues("Set-Cookie").toString());

        HttpResponse<String> create = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/tools"))
                .header("X-Admin-API-Key", adminApiKey).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"cookie-check-" + UUID.randomUUID() + "\",\"toolType\":\"FILESYSTEM\"}"))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(201, create.statusCode(), create.body());
        assertTrue(create.headers().allValues("Set-Cookie").isEmpty(), create.headers().allValues("Set-Cookie").toString());
    }

    @Test
    @DisplayName("Session cookie: HttpOnly, SameSite=Strict, not Secure on http://localhost; timeout 30 min")
    void cookieAttributes() throws Exception {
        String email = "cookie-" + UUID.randomUUID() + "@example.test";
        new OperatorTestSupport(null, operatorRepository, passwordEncoder).create(email, "Cookie", OperatorRole.VIEWER);
        String base = "http://localhost:" + port;

        HttpResponse<String> csrf = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/csrf")).build(),
                HttpResponse.BodyHandlers.ofString());
        List<String> csrfCookies = csrf.headers().allValues("Set-Cookie");
        String xsrf = cookieValue(csrfCookies, "XSRF-TOKEN");
        assertNotNull(xsrf, "XSRF-TOKEN cookie expected, got " + csrfCookies);
        String xsrfCookie = csrfCookies.stream().filter(c -> c.startsWith("XSRF-TOKEN=")).findFirst().orElseThrow();
        assertTrue(xsrfCookie.contains("SameSite=Strict"), xsrfCookie);
        assertFalse(xsrfCookie.contains("HttpOnly"), xsrfCookie);

        HttpResponse<String> login = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/login"))
                        .header("Content-Type", "application/json")
                        .header("Cookie", "XSRF-TOKEN=" + xsrf)
                        .header("X-XSRF-TOKEN", xsrf)
                        .POST(HttpRequest.BodyPublishers.ofString(OperatorTestSupport.loginBody(email, OperatorTestSupport.PASSWORD)))
                        .build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, login.statusCode(), login.body());
        String session = login.headers().allValues("Set-Cookie").stream()
                .filter(c -> c.startsWith("JSESSIONID=")).findFirst().orElseThrow();
        assertTrue(session.contains("HttpOnly"), session);
        assertTrue(session.contains("SameSite=Strict"), session);
        assertFalse(session.contains("Secure"), session);

        assertEquals(Duration.ofMinutes(30), serverProperties.getServlet().getSession().getTimeout());

        String sessionId = cookieValue(login.headers().allValues("Set-Cookie"), "JSESSIONID");
        HttpResponse<String> me = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/me"))
                .header("Cookie", "JSESSIONID=" + sessionId).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, me.statusCode());
        assertTrue(me.body().contains(email));
    }
}
