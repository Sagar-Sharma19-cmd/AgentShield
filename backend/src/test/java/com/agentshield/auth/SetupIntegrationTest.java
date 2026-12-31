package com.agentshield.auth;

import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static com.agentshield.auth.OperatorTestSupport.xsrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * First-admin setup works exactly once. A fresh context (DirtiesContext), because the setup state lives in the
 * SetupTokenService singleton and another test class may already have completed setup in a cached context.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DirtiesContext(classMode = DirtiesContext.ClassMode.BEFORE_CLASS)
class SetupIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private OperatorRepository operatorRepository;
    @Autowired private SetupTokenService setupTokenService;
    @Autowired private JdbcTemplate jdbc;

    private static String body(String token, String email) {
        return "{\"token\":\"" + token + "\",\"email\":\"" + email + "\",\"displayName\":\"First Admin\","
                + "\"password\":\"first-admin-password\"}";
    }

    @Test
    @DisplayName("Setup: status true -> wrong token 401 -> right token 201 ADMIN -> 404 forever, status false")
    void setupOnce() throws Exception {
        operatorRepository.deleteAll();
        String token = setupTokenService.issueIfNoOperators().orElseThrow();

        mockMvc.perform(get("/api/v1/auth/setup-status"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.setupRequired").value(true));
        mockMvc.perform(post("/api/v1/auth/setup").contentType(MediaType.APPLICATION_JSON).content(body(token, "a@example.test")))
                .andExpect(status().isForbidden());  // CSRF is required on setup too
        mockMvc.perform(post("/api/v1/auth/setup").with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body("not-the-token", "a@example.test")))
                .andExpect(status().isUnauthorized());
        assertEquals(0, operatorRepository.count());

        mockMvc.perform(post("/api/v1/auth/setup").with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(token, "First@Example.Test")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value("first@example.test"))
                .andExpect(jsonPath("$.role").value("ADMIN"))
                .andExpect(jsonPath("$.passwordHash").doesNotExist());
        assertEquals(OperatorRole.ADMIN, operatorRepository.findByEmail("first@example.test").orElseThrow().getRole());

        // Same token again, a new email: 404. Setup is closed.
        mockMvc.perform(post("/api/v1/auth/setup").with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(token, "second@example.test")))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/auth/setup-status")).andExpect(jsonPath("$.setupRequired").value(false));

        // Even with the table emptied again, setup stays closed for the life of this process.
        operatorRepository.deleteAll();
        assertTrue(setupTokenService.issueIfNoOperators().isEmpty());
        assertFalse(setupTokenService.setupAvailable());
        mockMvc.perform(post("/api/v1/auth/setup").with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(token, "third@example.test")))
                .andExpect(status().isNotFound());

        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM admin_audit_log WHERE action = 'SETUP_COMPLETED' AND actor = 'first@example.test'",
                Integer.class));
        // The token never reaches the database.
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM admin_audit_log WHERE detail LIKE ?", Integer.class,
                "%" + token + "%"));
    }
}
