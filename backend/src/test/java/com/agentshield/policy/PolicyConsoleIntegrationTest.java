package com.agentshield.policy;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Policies managed from the console (V18), four-eyes off: roles, identity, stale changes, admin log, history, validate. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PolicyConsoleIntegrationTest extends AbstractPolicyConsoleTest {

    @Test
    @DisplayName("VIEWER and REVIEWER read everything; every change, validate and the dry run are 403 for them")
    void roles() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        for (MockHttpSession session : List.of(viewer, reviewer)) {
            for (String path : List.of("", "/active", "/state", "/activations", "/0", "/1", "/" + draft.get("version").asInt())) {
                as(session, get("/api/v1/policies" + path), null).andExpect(status().isOk());
            }
            as(session, post("/api/v1/policies"), Map.of("yaml", DENY_DELETES)).andExpect(status().isForbidden());
            as(session, post("/api/v1/policies/validate"), Map.of("yaml", DENY_DELETES)).andExpect(status().isForbidden());
            as(session, post("/api/v1/policies/1/test"), List.of(Map.of("action", "READ", "tool", "t", "resource", "r")))
                    .andExpect(status().isForbidden());
            edit(session, draft, BundledPolicy.yaml(), "x").andExpect(status().isForbidden());
            activate(session, draft, 1).andExpect(status().isForbidden());
            rollback(session, 1, 1).andExpect(status().isForbidden());
        }
        assertEquals(1, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("Signed-in operator: name and id come from the session at every step; typed names are ignored")
    void identityFromSession() throws Exception {
        JsonNode created = json(as(ada, post("/api/v1/policies"),
                Map.of("yaml", BundledPolicy.yaml(), "createdBy", "Mallory")).andExpect(status().isCreated())
                .andExpect(jsonPath("$.createdBy").value("Ada Admin"))
                .andExpect(jsonPath("$.createdByOperatorId").value(adaId.toString()))
                .andExpect(jsonPath("$.lastEditedBy").value(nullValue())));
        int version = created.get("version").asInt();

        JsonNode edited = json(as(grace, put("/api/v1/policies/" + version), Map.of("yaml", DENY_DELETES, "editedBy", "Mallory",
                "expectedSha256", created.get("sha256").asText(), "expectedUpdatedAt", created.get("updatedAt")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.createdBy").value("Ada Admin"))
                .andExpect(jsonPath("$.lastEditedBy").value("Grace Admin"))
                .andExpect(jsonPath("$.lastEditedByOperatorId").value(graceId.toString())));

        activate(ada, edited, 1).andExpect(status().isOk())
                .andExpect(jsonPath("$.activatedBy").value("Ada Admin"))
                .andExpect(jsonPath("$.activatedByOperatorId").value(adaId.toString()));
        rollback(grace, version, 1).andExpect(status().isOk())
                .andExpect(jsonPath("$.activatedBy").value("Grace Admin"));

        as(viewer, get("/api/v1/policies/activations"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(3)))
                .andExpect(jsonPath("$[0].kind").value("ROLLBACK"))
                .andExpect(jsonPath("$[0].fromVersion").value(version))
                .andExpect(jsonPath("$[0].toVersion").value(1))
                .andExpect(jsonPath("$[0].activatedByOperatorId").value(graceId.toString()))
                .andExpect(jsonPath("$[1].kind").value("ACTIVATE"))
                .andExpect(jsonPath("$[1].fromVersion").value(1))
                .andExpect(jsonPath("$[1].activatedBy").value("Ada Admin"))
                .andExpect(jsonPath("$[2].fromVersion").value(nullValue()))
                .andExpect(jsonPath("$[2].activatedBy").value("system"));
        as(viewer, get("/api/v1/policies/activations").param("limit", "1"), null).andExpect(jsonPath("$", hasSize(1)));
        as(viewer, get("/api/v1/policies/activations").param("limit", "0"), null).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Admin key: the typed label still works, ids stay null, and older requests without expected values are accepted")
    void adminKeyUnchanged() throws Exception {
        JsonNode created = json(as(null, post("/api/v1/policies"), Map.of("yaml", BundledPolicy.yaml(), "createdBy", "script"))
                .andExpect(jsonPath("$.createdBy").value("script"))
                .andExpect(jsonPath("$.createdByOperatorId").value(nullValue())));
        String path = "/api/v1/policies/" + created.get("version").asInt();
        as(null, put(path), Map.of("yaml", DENY_DELETES, "note", "v2")).andExpect(status().isOk())
                .andExpect(jsonPath("$.lastEditedBy").value("admin"));
        as(null, post(path + "/activate"), Map.of("activatedBy", "ops")).andExpect(status().isOk())
                .andExpect(jsonPath("$.activatedBy").value("ops"))
                .andExpect(jsonPath("$.activatedByOperatorId").value(nullValue()));
        as(null, post("/api/v1/policies/rollback"), Map.of()).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.activatedBy").value("activatedBy is required"));
        as(null, post("/api/v1/policies/rollback"), Map.of("activatedBy", "ops")).andExpect(status().isOk());

        // When the key does send what it saw, it is checked.
        as(null, post(path + "/activate"), Map.of("activatedBy", "ops", "expectedActiveVersion", 7)).andExpect(status().isConflict());
        as(null, post(path + "/activate"), Map.of("activatedBy", "ops", "expectedSha256", "0".repeat(64)))
                .andExpect(status().isConflict());
        as(null, post("/api/v1/policies/rollback"), Map.of("activatedBy", "ops", "expectedActiveVersion", 7))
                .andExpect(status().isConflict());
        assertEquals(1, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("Signed-in operator must send what they saw: 400 naming the missing field")
    void expectedValuesRequired() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        String path = "/api/v1/policies/" + draft.get("version").asInt();
        as(ada, put(path), Map.of("yaml", DENY_DELETES)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.expectedSha256").exists());
        as(ada, put(path), Map.of("yaml", DENY_DELETES, "expectedSha256", draft.get("sha256").asText()))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.expectedUpdatedAt").exists());
        as(ada, post(path + "/activate"), Map.of("expectedActiveVersion", 1)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.expectedSha256").exists());
        as(ada, post(path + "/activate"), Map.of("expectedSha256", draft.get("sha256").asText()))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.expectedActiveVersion").exists());
        as(ada, post("/api/v1/policies/rollback"), Map.of("expectedActiveVersion", 1)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.expectedTargetVersion").exists());
        assertEquals(1, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("Editing a draft someone else changed is a 409 and keeps their text, also when only the note changed")
    void staleEdit() throws Exception {
        JsonNode loaded = draft(ada, BundledPolicy.yaml());
        int version = loaded.get("version").asInt();
        edit(grace, loaded, DENY_DELETES, "grace").andExpect(status().isOk());
        edit(ada, loaded, BundledPolicy.yaml() + "# ada\n", "ada").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("Grace Admin")));
        JsonNode current = version(ada, version);
        assertEquals(DENY_DELETES, current.get("yaml").asText());
        assertEquals("grace", current.get("note").asText());

        // Same text, new note: the sha256 is equal, updatedAt is not.
        edit(grace, current, DENY_DELETES, "a better note").andExpect(status().isOk());
        edit(ada, current, BundledPolicy.yaml(), "ada").andExpect(status().isConflict());
        assertEquals("a better note", version(ada, version).get("note").asText());

        // A draft that was activated meanwhile cannot be edited either.
        JsonNode latest = version(ada, version);
        activate(grace, latest, 1).andExpect(status().isOk());
        edit(ada, latest, BundledPolicy.yaml(), "ada").andExpect(status().isConflict());
    }

    @Test
    @DisplayName("Activation is refused (409) when the draft's text or the version in force changed since the review")
    void staleActivation() throws Exception {
        JsonNode reviewed = draft(ada, BundledPolicy.yaml());
        JsonNode edited = json(edit(grace, reviewed, DENY_DELETES, "n").andExpect(status().isOk()));
        activate(ada, reviewed, 1).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("changed by Grace Admin after you reviewed it")));
        assertEquals(1, policyEngine.activePolicy().version());

        JsonNode other = draft(grace, BundledPolicy.yaml() + "# other\n");
        activate(grace, other, 1).andExpect(status().isOk());
        activate(ada, edited, 1).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("is in force now, not version 1")));
        assertEquals(other.get("version").asInt(), policyEngine.activePolicy().version());
        activate(ada, edited, other.get("version").asInt()).andExpect(status().isOk());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM policy_versions WHERE status = 'ACTIVE'", Integer.class));
    }

    @Test
    @DisplayName("Rollback is refused (409) when the version in force or the version it would restore changed")
    void staleRollback() throws Exception {
        int two = draft(ada, DENY_DELETES).get("version").asInt();
        activate(ada, version(ada, two), 1).andExpect(status().isOk());
        int three = draft(ada, BundledPolicy.yaml() + "# three\n").get("version").asInt();
        as(viewer, get("/api/v1/policies/state"), null).andExpect(jsonPath("$.rollbackVersion").value(1));

        // Ada sees "roll back from 2 to 1"; Grace activates 3, then 2 again: 2 is in force, but now came from 3.
        activate(grace, version(grace, three), two).andExpect(status().isOk());
        rollback(ada, two, 1).andExpect(status().isConflict());
        activate(grace, version(grace, two), three).andExpect(status().isOk());
        rollback(ada, two, 1).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("would now restore version " + three)));
        assertEquals(two, policyEngine.activePolicy().version());
        rollback(ada, two, three).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(three));
        assertEquals(three, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("A version whose text was changed outside the API cannot be activated")
    void tamperedVersion() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        jdbc.update("UPDATE policy_versions SET yaml = ? WHERE version = ?", BundledPolicy.yaml(), draft.get("version").asInt());
        activate(ada, draft, 1).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("stored sha256")));
        as(null, post("/api/v1/policies/" + draft.get("version").asInt() + "/activate"), Map.of("activatedBy", "ops"))
                .andExpect(status().isConflict());
        assertEquals(1, policyEngine.activePolicy().version());
    }

    @Test
    @DisplayName("Admin log: draft created, edited, activated, rolled back, with the actor and hashes, never the YAML or note")
    void adminLogRows() throws Exception {
        JsonNode created = json(as(ada, post("/api/v1/policies"), Map.of("yaml", BundledPolicy.yaml(), "note", "SECRET-NOTE"))
                .andExpect(status().isCreated()));
        int version = created.get("version").asInt();
        JsonNode edited = json(edit(grace, created, DENY_DELETES, "SECRET-NOTE").andExpect(status().isOk()));
        edit(ada, created, DENY_DELETES, "stale").andExpect(status().isConflict()); // refused: not logged
        activate(ada, edited, 1).andExpect(status().isOk());
        rollback(grace, version, 1).andExpect(status().isOk());

        List<Map<String, Object>> rows = adminLog();
        assertEquals(List.of("POLICY_DRAFT_CREATED", "POLICY_DRAFT_EDITED", "POLICY_ACTIVATED", "POLICY_ROLLED_BACK"),
                rows.stream().map(r -> r.get("action")).toList());
        assertEquals(List.of("ada@example.test", "grace@example.test", "ada@example.test", "grace@example.test"),
                rows.stream().map(r -> r.get("actor")).toList());
        assertEquals("version " + version, rows.get(1).get("target"));
        assertTrue(rows.get(1).get("detail").toString().contains(created.get("sha256").asText() + " -> " + edited.get("sha256").asText()));
        for (Map<String, Object> row : rows) {
            String detail = row.get("detail").toString();
            assertFalse(detail.contains("MARKER-IN-YAML") || detail.contains("rules") || detail.contains("SECRET-NOTE")
                    || detail.contains("Mallory"), detail);
        }
    }

    @Test
    @DisplayName("Versions carry the parsed rules; version 0 is readable but cannot be tested or activated")
    void rulesAndBundledVersion() throws Exception {
        as(viewer, get("/api/v1/policies/1"), null)
                .andExpect(jsonPath("$.rules", hasSize(11)))
                .andExpect(jsonPath("$.rules[0].id").value("deny-secret-resources"))
                .andExpect(jsonPath("$.rules[0].actions").value(nullValue()))
                .andExpect(jsonPath("$.rules[0].resource.endsWith[0]").value(".env"))
                .andExpect(jsonPath("$.rules[1].actions[0]").value("DELETE"))
                .andExpect(jsonPath("$.defaultRule.decision").value("DENY"))
                .andExpect(jsonPath("$.activationBlockedReason").value(nullValue()));
        as(viewer, get("/api/v1/policies/0"), null)
                .andExpect(jsonPath("$.version").value(0))
                .andExpect(jsonPath("$.inForce").value(false))
                .andExpect(jsonPath("$.yaml").value(BundledPolicy.yaml()));
        as(ada, post("/api/v1/policies/0/activate"), Map.of("expectedSha256", "x", "expectedActiveVersion", 1))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("State reports the fail-safe default, and a valid version can be activated out of it")
    void failSafeState() throws Exception {
        as(viewer, get("/api/v1/policies/state"), null)
                .andExpect(jsonPath("$.inForceVersion").value(1))
                .andExpect(jsonPath("$.failSafe").value(false))
                .andExpect(jsonPath("$.rollbackVersion").value(nullValue()))
                .andExpect(jsonPath("$.fourEyesRequired").value(false));
        JsonNode draft = draft(ada, DENY_DELETES);
        String original = jdbc.queryForObject("SELECT sha256 FROM policy_versions WHERE version = 1", String.class);
        jdbc.update("UPDATE policy_versions SET sha256 = 'tampered' WHERE version = 1");
        try {
            policyService.loadActivePolicy();
            as(viewer, get("/api/v1/policies/state"), null)
                    .andExpect(jsonPath("$.inForceVersion").value(0)).andExpect(jsonPath("$.failSafe").value(true));
            activate(ada, draft, 1).andExpect(status().isConflict());
            activate(ada, draft, 0).andExpect(status().isOk());
            as(viewer, get("/api/v1/policies/state"), null).andExpect(jsonPath("$.failSafe").value(false));
        } finally {
            jdbc.update("UPDATE policy_versions SET sha256 = ? WHERE version = 1", original);
        }
    }

    @Test
    @DisplayName("Validate stores nothing: errors with lines, or the parsed rules and invariants")
    void validate() throws Exception {
        as(ada, post("/api/v1/policies/validate"), Map.of("yaml", DENY_DELETES.replace("decision: REVIEW", "decision: REVEIW")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.errors[0].message").value(containsString("REVEIW")))
                .andExpect(jsonPath("$.errors[0].line").isNumber());
        as(ada, post("/api/v1/policies/validate"), Map.of("yaml", DENY_DELETES)).andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.rules", hasSize(12)))
                .andExpect(jsonPath("$.invariants", hasSize(4)));
        as(ada, post("/api/v1/policies/validate"), Map.of("yaml", "")).andExpect(status().isOk())
                .andExpect(jsonPath("$.errors[0].line").value(1));
        as(ada, post("/api/v1/policies/validate"), Map.of("yaml", PolicyControllerIntegrationTest.UNSAFE_POLICY))
                .andExpect(jsonPath("$.valid").value(true)).andExpect(jsonPath("$.invariants[0].passed").value(false));
        as(ada, post("/api/v1/policies/validate"), Map.of("yaml", "x".repeat(PolicyParser.MAX_CODE_POINTS + 1)))
                .andExpect(status().isBadRequest());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM policy_versions", Integer.class));
        assertEquals(0, adminLog().size());
    }

    @Test
    @DisplayName("The dry run names the tested text and gives the active reason and sensitivity for the comparison")
    void dryRunDetails() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        as(ada, post("/api/v1/policies/" + draft.get("version").asInt() + "/test"),
                List.of(Map.of("action", "DELETE", "tool", "filesystem", "resource", "tmp/x")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sha256").value(draft.get("sha256").asText()))
                .andExpect(jsonPath("$.results[0].decision").value("DENY"))
                .andExpect(jsonPath("$.results[0].activeDecision").value("REVIEW"))
                .andExpect(jsonPath("$.results[0].activeResourceSensitivity").value("SENSITIVE"))
                .andExpect(jsonPath("$.results[0].activeReason").value(containsString("requires human review")));
    }

    @Test
    @DisplayName("Four-eyes off: the author may activate their own draft")
    void authorMayActivate() throws Exception {
        JsonNode draft = draft(ada, DENY_DELETES);
        assertTrue(version(ada, draft.get("version").asInt()).get("activationBlockedReason").isNull());
        activate(ada, draft, 1).andExpect(status().isOk());
    }
}
