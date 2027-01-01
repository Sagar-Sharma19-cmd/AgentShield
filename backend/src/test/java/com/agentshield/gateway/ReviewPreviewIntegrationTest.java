package com.agentshield.gateway;

import com.agentshield.auth.OperatorTestSupport;
import com.agentshield.config.MutableClock;
import com.agentshield.config.MutableClockConfig;
import com.agentshield.inspection.ArgumentPreview;
import com.agentshield.inspection.ArgumentPreviewBuilder;
import com.agentshield.operator.OperatorRepository;
import com.agentshield.operator.OperatorRole;
import com.agentshield.security.AdminApiKeyAuthenticationFilter;
import com.agentshield.security.AgentApiKeyAuthenticationFilter;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** "What will be sent" (V17): who can read the preview of a held request, and that it never goes anywhere else. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClockConfig.class)
@ExtendWith(OutputCaptureExtension.class)
class ReviewPreviewIntegrationTest extends AbstractTrajectoryGatewayTest {

    private static final String MARKER = "preview-marker-51c2";
    private static final String EMAIL = "dora.preview" + "@" + "example.org";

    @Autowired private MutableClock clock;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private OperatorRepository operators;
    @Autowired private PasswordEncoder encoder;
    @MockitoSpyBean private ArgumentPreviewBuilder previewBuilder;

    @Value("${agentshield.security.admin-api-key}")
    private String adminApiKey;

    @BeforeEach
    void setClock() {
        clock.set(Instant.now());
    }

    @Test
    @DisplayName("Detail shows the redacted preview to the admin key and every signed-in role; nothing else carries it")
    void onlyOnDetail(CapturedOutput output) throws Exception {
        Map<String, Object> arguments = new LinkedHashMap<>();
        arguments.put("title", MARKER);
        arguments.put("body", "Write to " + EMAIL);
        String evaluated = body(evaluate(arguments).andExpect(status().isOk()));
        assertFalse(evaluated.contains(MARKER));
        String id = json(evaluated).get("reviewRequestId").asText();

        admin(get("/api/v1/reviews/{id}", id))
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.argumentsPreview.status").value("AVAILABLE"))
                .andExpect(jsonPath("$.argumentsPreview.truncated").value(false))
                .andExpect(jsonPath("$.argumentsPreview.entries[0].path").value("title"))
                .andExpect(jsonPath("$.argumentsPreview.entries[0].text").value(MARKER))
                .andExpect(jsonPath("$.argumentsPreview.entries[1].text").value("Write to [REDACTED:EMAIL]"));

        operators.deleteAll();
        var sessions = new OperatorTestSupport(mockMvc, operators, encoder).sessionsForAllRoles();
        for (OperatorRole role : OperatorRole.values()) {
            mockMvc.perform(get("/api/v1/reviews/{id}", id).session(sessions.get(role))).andExpect(status().isOk())
                    .andExpect(jsonPath("$.argumentsPreview.entries[0].text").value(MARKER));
        }
        mockMvc.perform(get("/api/v1/reviews/{id}", id)).andExpect(status().isUnauthorized());
        mockMvc.perform(agent(get("/api/v1/reviews/{id}", id))).andExpect(status().isUnauthorized());

        StringBuilder elsewhere = new StringBuilder(evaluated);
        elsewhere.append(body(admin(get("/api/v1/reviews").param("status", "PENDING"))));
        elsewhere.append(body(mockMvc.perform(agent(get("/api/v1/gateway/reviews/{id}", id))).andExpect(status().isOk())));
        elsewhere.append(body(admin(post("/api/v1/reviews/{id}/start", id))));
        elsewhere.append(body(admin(post("/api/v1/reviews/{id}/approve", id).contentType(MediaType.APPLICATION_JSON)
                .content("{\"reviewer\":\"Dora\"}"))));
        elsewhere.append(body(mockMvc.perform(agent(post("/api/v1/gateway/reviews/{id}/claim", id))).andExpect(status().isOk())));
        elsewhere.append(body(admin(get("/api/v1/audit"))));
        elsewhere.append(dump("audit_logs")).append(dump("admin_audit_log"));
        assertFalse(elsewhere.toString().contains(MARKER));
        assertFalse(elsewhere.toString().contains("argumentsPreview"));
        assertFalse(output.getAll().contains(MARKER));
        assertFalse(dump("review_requests").contains(EMAIL));

        // Still there after the decision and the claim.
        admin(get("/api/v1/reviews/{id}", id)).andExpect(jsonPath("$.argumentsPreview.entries[0].text").value(MARKER));
    }

    @Test
    @DisplayName("A claim still binds the exact arguments, including text that the preview hides")
    void hashUnchanged() throws Exception {
        String shown = "a".repeat(ArgumentPreviewBuilder.MAX_VALUE_LENGTH);
        String id = json(body(evaluate(Map.of("body", shown + "hidden tail")).andExpect(status().isOk())))
                .get("reviewRequestId").asText();
        admin(get("/api/v1/reviews/{id}", id))
                .andExpect(jsonPath("$.argumentsPreview.truncated").value(true))
                .andExpect(jsonPath("$.argumentsPreview.hiddenCharacters").value(11));
        admin(post("/api/v1/reviews/{id}/start", id));
        admin(post("/api/v1/reviews/{id}/approve", id).contentType(MediaType.APPLICATION_JSON).content("{\"reviewer\":\"D\"}"));
        String token = json(body(mockMvc.perform(agent(post("/api/v1/gateway/reviews/{id}/claim", id))).andExpect(status().isOk())))
                .get("decisionToken").asText();
        redeem(token, Map.of("body", shown + "another tail")).andExpect(status().isForbidden());
        redeem(token, Map.of("body", shown + "hidden tail")).andExpect(status().isOk());
    }

    @Test
    @DisplayName("No arguments; an older review without a preview; a NUL character")
    void otherStates() throws Exception {
        String none = json(body(evaluate(null).andExpect(status().isOk()))).get("reviewRequestId").asText();
        admin(get("/api/v1/reviews/{id}", none)).andExpect(jsonPath("$.argumentsPreview.status").value("NO_ARGUMENTS"));

        jdbc.update("UPDATE review_requests SET arguments_preview = NULL WHERE id = ?", UUID.fromString(none));
        JsonNode old = json(body(admin(get("/api/v1/reviews/{id}", none))));
        assertTrue(old.has("argumentsPreview") && old.get("argumentsPreview").isNull());

        String nul = json(body(evaluate(List.of("a\u0000b")).andExpect(status().isOk()))).get("reviewRequestId").asText();
        admin(get("/api/v1/reviews/{id}", nul)).andExpect(jsonPath("$.argumentsPreview.entries[0].text").value("a\u2400b"));
    }

    @Test
    @DisplayName("The review is created when its preview cannot be built")
    void unavailable() throws Exception {
        doReturn(new ArgumentPreview(ArgumentPreview.Status.UNAVAILABLE, List.of(), false, 0, 0))
                .when(previewBuilder).build(any());
        JsonNode response = json(body(evaluate(Map.of("a", "b")).andExpect(status().isOk())));
        assertEquals("REVIEW", response.get("decision").asText());
        admin(get("/api/v1/reviews/{id}", response.get("reviewRequestId").asText()))
                .andExpect(jsonPath("$.argumentsPreview.status").value("UNAVAILABLE"));
    }

    /** A DELETE, which the default policy always holds for review. */
    private ResultActions evaluate(Object arguments) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("agentId", AGENT_ID);
        body.put("sessionId", "preview-" + UUID.randomUUID());
        body.put("tool", "filesystem");
        body.put("action", "DELETE");
        body.put("resource", "tmp/build-cache");
        if (arguments != null) {
            body.put("arguments", arguments);
        }
        return mockMvc.perform(agent(post("/api/v1/gateway/evaluate")).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions redeem(String token, Object arguments) throws Exception {
        return mockMvc.perform(agent(post("/api/v1/gateway/decisions/redeem")).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("token", token, "tool", "filesystem", "action", "DELETE",
                        "resource", "tmp/build-cache", "arguments", arguments))));
    }

    private MockHttpServletRequestBuilder agent(MockHttpServletRequestBuilder request) {
        return request.header(AgentApiKeyAuthenticationFilter.HEADER, agentApiKey);
    }

    private ResultActions admin(MockHttpServletRequestBuilder request) throws Exception {
        return mockMvc.perform(request.header(AdminApiKeyAuthenticationFilter.HEADER, adminApiKey)).andExpect(status().isOk());
    }

    private static String body(ResultActions result) throws Exception {
        return result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private JsonNode json(String body) throws Exception {
        return objectMapper.readTree(body);
    }

    private String dump(String table) {
        StringBuilder out = new StringBuilder();
        for (Map<String, Object> row : jdbc.queryForList("SELECT * FROM " + table)) {
            for (Object value : row.values()) {
                out.append(value instanceof byte[] bytes ? new String(bytes, StandardCharsets.UTF_8) : value).append('|');
            }
        }
        return out.toString();
    }
}
