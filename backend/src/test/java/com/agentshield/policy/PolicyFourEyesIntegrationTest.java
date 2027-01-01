package com.agentshield.policy;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The four-eyes rule switched on: enforced by the backend for operators and for the shared admin key. */
@SpringBootTest(properties = "agentshield.policy.four-eyes.enabled=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PolicyFourEyesIntegrationTest extends AbstractPolicyConsoleTest {

    @Test
    @DisplayName("The author is refused (403) and another admin can activate; each caller is told their own answer")
    void authorCannotActivate() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        int version = draft.get("version").asInt();
        as(ada, get("/api/v1/policies/state"), null).andExpect(jsonPath("$.fourEyesRequired").value(true));
        as(ada, get("/api/v1/policies/" + version), null)
                .andExpect(jsonPath("$.activationBlockedReason").value(containsString("you created version " + version)));
        as(grace, get("/api/v1/policies/" + version), null).andExpect(jsonPath("$.activationBlockedReason").value(nullValue()));

        activate(ada, draft, 1).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(containsString("Another admin must activate it")));
        assertEquals(1, policyEngine.activePolicy().version());
        activate(grace, draft, 1).andExpect(status().isOk());
        assertEquals(version, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("The last editor is refused as well, and so is the creator of a draft someone else edited")
    void editorCannotActivate() throws Exception {
        JsonNode draft = draft(ada, BundledPolicy.yaml());
        JsonNode edited = json(edit(grace, draft, DENY_DELETES, "n").andExpect(status().isOk()));
        activate(grace, edited, 1).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(containsString("you last edited")));
        activate(ada, edited, 1).andExpect(status().isForbidden());
        assertEquals(1, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("The admin key cannot activate at all, and a draft it wrote or edited cannot be activated by anyone")
    void adminKey() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        as(null, post("/api/v1/policies/" + draft.get("version").asInt() + "/activate"), Map.of("activatedBy", "Someone Else"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value(containsString("admin key is shared")));

        JsonNode byKey = draft(null, DENY_DELETES);
        activate(ada, byKey, 1).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(containsString("author is not known")));

        JsonNode editedByKey = json(edit(null, draft, DENY_DELETES + "# key\n", "n").andExpect(status().isOk()));
        activate(grace, editedByKey, 1).andExpect(status().isForbidden());
        assertEquals(1, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("Rollback stays possible for one admin and for the admin key, even to or from their own version")
    void rollbackAlone() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        int version = draft.get("version").asInt();
        activate(grace, draft, 1).andExpect(status().isOk());
        rollback(ada, version, 1).andExpect(status().isOk());
        assertEquals(1, policyEngine.activePolicy().version());

        // Archived versions: an author still cannot activate their own, another admin can.
        JsonNode archived = version(ada, version);
        activate(ada, archived, 1).andExpect(status().isForbidden());
        activate(grace, archived, 1).andExpect(status().isOk());
        as(null, post("/api/v1/policies/rollback"), Map.of("activatedBy", "on-call")).andExpect(status().isOk());
        assertEquals(1, policyEngine.activePolicy().version());

        // The seed has no known author but has been in force, so an admin may activate it by number.
        activate(grace, archived, 1).andExpect(status().isOk());
        activate(ada, version(ada, 1), version).andExpect(status().isOk());
    }

    @Test
    @DisplayName("The invariants still apply to the second admin")
    void invariantsStillApply() throws Exception {
        JsonNode unsafe = draft(ada, PolicyControllerIntegrationTest.UNSAFE_POLICY);
        activate(grace, unsafe, 1).andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.invariants[0].passed").value(false));
        assertEquals(1, policyEngine.activePolicy().version());
    }
}
