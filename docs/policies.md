# Policies as code (P1)

The gateway's security policy is a versioned YAML document stored in the database (`policy_versions`, V15).
An admin can create a draft, dry-run it against sample requests, activate it and roll it back, in the console
([Console](#console)) or through the API. None of this needs a restart. Version 1 is the original Java `PolicyEngine` rule set, written as YAML, and it behaves exactly
as before (see [Parity](#parity-with-the-original-java-rules)).

Source: `backend/src/main/java/com/agentshield/policy/` (`PolicyParser`, `CompiledPolicy`, `PolicyEngine`,
`PolicyInvariants`, `PolicyService`, `PolicyController`). The bundled default is
`backend/src/main/resources/policies/default-policy.yaml`.

## Where policy sits in the gateway

```
Authentication -> PermissionEngine -> Content inspection -> POLICY -> Risk Engine -> Trajectory -> Audit -> Review
```

- The policy runs only for authorized requests. It can return ALLOW, REVIEW or DENY, but it cannot grant
  something `PermissionEngine` refused. A policy DENY is final.
- **Content inspection is a separate step before the policy and is not part of the YAML.** Secrets, personal
  data and prompt-injection patterns in the arguments or resource are handled by `ContentInspector`
  (`agentshield.inspection.*` properties), not by policy rules.
- The Risk Engine and trajectory analysis can only escalate the policy's decision afterwards.
- `GatewayService` reads the engine once per request, so exactly one policy version decides each request.
  That version and the deciding rule id are written to `audit_logs.policy_version` and
  `audit_logs.policy_rule_id`, and returned by the Audit API as `policyVersion` and `policyRuleId`. Both are
  `null` when the policy did not decide (an authorization or content-inspection denial, output inspection, an
  approval claim) and on rows written before V15.

## Rule format

```yaml
description: Optional text about the whole policy.

rules:                          # required, ordered; may be empty. First match wins.
  - id: deny-production-delete  # required, kebab-case, unique, at most 64 characters, not "default"
    description: DELETE on a production resource.   # required
    match:                      # required; {} matches every request
      actions: [DELETE]         # optional: READ | WRITE | DELETE | EXECUTE | EXTERNAL_REQUEST. Omitted = any
      tools: [db-tool]          # optional: exact tool names. Omitted = any tool
      resource:                 # optional. Omitted = any resource. A rule matches if ANY pattern matches
        contains:   ["prod", "production"]
        startsWith: ["db/"]
        endsWith:   [".sql"]
        glob:       ["backups/**/*.dump"]
    decision: DENY              # required: ALLOW | REVIEW | DENY
    riskScore: 95               # required: whole number 0-100
    resourceSensitivity: CRITICAL   # required: PUBLIC | INTERNAL | SENSITIVE | CRITICAL
    reason: Destructive DELETE action on production resource is denied by policy.   # required

default:                        # required: used when no rule matches. Recorded as rule id "default"
  decision: DENY
  riskScore: 85
  resourceSensitivity: SENSITIVE
  reason: Action not explicitly permitted by security policy.
```

### Matching

- Rules are checked top to bottom. The first rule whose conditions all hold decides. If none does, the
  `default` decides.
- Within `match`, all given conditions must hold: the action is listed, the tool is listed, and the resource
  matches. A missing condition means "any".
- Within `match.resource`, **any** listed pattern of any kind is enough.
- **Case:** the resource is lower-cased (`Locale.ROOT`) before matching, and patterns are lower-cased when the
  policy is compiled. So resource matching is case-insensitive, exactly like the original Java rules. A
  missing resource is treated as the empty string. Tool names are compared exactly (case-sensitive).
- `glob`: `*` matches any run of characters except `/`, `**` matches any run including `/`, `?` matches one
  character except `/`. Everything else is literal and the whole resource must match. So `*.pem` matches
  `server.pem` but not `certs/server.pem`; use `**/*.pem` or `endsWith: [".pem"]` for that.
- **There is no regex.** Substring, prefix and suffix tests are plain string operations, and globs are matched
  by a dynamic programme that is linear in pattern length times resource length. A hostile pattern cannot cause
  catastrophic backtracking (ReDoS).

### Validation

`POST` and `PUT` validate the whole document and return **422** with every problem and its 1-based line number,
sorted by line:

```json
{
  "status": 422,
  "error": "Unprocessable Entity",
  "message": "Policy is not valid: 2 error(s).",
  "errors": [
    { "line": 4, "message": "Unknown key 'priority' in a rule. Allowed keys: id, description, match, decision, riskScore, resourceSensitivity, reason." },
    { "line": 9, "message": "Duplicate rule id 'review-delete' (first used on line 2)." }
  ],
  "invariants": []
}
```

Errors include: unknown keys (at any level), duplicate keys, duplicate or badly formed rule ids, a missing
`rules` or `default`, missing required keys, invalid enum values (the allowed values are listed), a `riskScore`
that is not a whole number from 0 to 100, empty lists (leave the key out to match anything), an empty
`resource` block, and YAML syntax errors. Text values must be YAML strings: `riskScore: "90"` and `reason: yes`
are errors.

### Limits and YAML safety

| Limit | Value |
|-------|-------|
| Document size | 65,536 characters (checked before parsing, and as SnakeYAML's code point limit) |
| Rules | 200 |
| Patterns per list | 50, each at most 256 characters |
| All resource patterns together | 8,192 characters (bounds the work of one evaluation) |
| `description`, `reason` | 500 characters |
| Nesting depth | 10 |
| Aliases to collections | 10 (stops "billion laughs" alias bombs) |

SnakeYAML is set up with `SafeConstructor`, and the document is only *composed* into a node tree. No Java object
is ever constructed from it. Global tags (for example `!!javax.script.ScriptEngineManager`) are refused by the
tag inspector, and any tag other than the plain core tags (`map`, `seq`, `str`, `int`, `bool`, `null`, `float`)
is a validation error. That includes `!custom`, `!!binary`, `!!set` and `!!timestamp`. Recursive keys and
duplicate keys are refused.

## Guard-rail invariants

Activation and rollback are refused (**422**, with the failing cases listed) if the policy breaks any of these.
The list lives in one place, `PolicyInvariants.java`:

| Id | Rule |
|----|------|
| `secrets-denied` | READ, WRITE or EXECUTE on `.env`, `*.pem`, `*.key` or `secrets/` must be **DENY** (REVIEW is not enough) |
| `production-delete-not-allowed` | DELETE on a production resource must not be ALLOW |
| `admin-execute-not-allowed` | EXECUTE on an admin or protected resource must not be ALLOW |
| `default-not-allow-for-destructive` | The default must not be ALLOW. The default applies to any unmatched action, so an ALLOW default would allow DELETE and EXECUTE |

How they are checked: each invariant has a fixed set of representative resources, for example `.env`,
`config/.env`, `app/.env.production`, `certs/server.pem`, `keys/server.key`, `secrets/` and
`deploy/secrets/db.yaml` for `secrets-denied`. Each case is evaluated for every tool name that any rule is
scoped to, plus one tool name no rule lists. That way a tool-scoped rule cannot get past the check.

**Limitation:** this is a check on samples, not a proof. A rule aimed at one specific path that is not in the
sample set (for example a glob for exactly `certs/ci.pem`) can still allow it. The dry-run test endpoint shows
the invariant results for a draft before you activate it.

The active policy is also checked when it is loaded at startup (see below).

## Lifecycle and storage

```
DRAFT --activate--> ACTIVE --(another version activated / rollback)--> ARCHIVED --activate--> ACTIVE
  ^ editable (PUT)       immutable                                      immutable
```

- `policy_versions`: `id`, `version` (unique, increasing, assigned by the server), `yaml` (exactly as
  submitted), `sha256` (of the UTF-8 text), `status`, `note`, `created_by`, `created_at`, `updated_at`,
  `activated_at`. V18 adds `created_by_operator_id`, `last_edited_by`, `last_edited_by_operator_id` and
  `last_edited_at`.
- Exactly one version is ACTIVE. On PostgreSQL a partial unique index (`status` WHERE `status = 'ACTIVE'`)
  enforces it. H2, used by the tests, has no partial indexes, so `PolicyService` enforces it as well. It
  archives the old version, flushes, activates the new one and checks the count, all in one transaction.
- `policy_activations`: `id`, `from_version`, `to_version`, `activated_by`, `activated_at`, `kind`
  (`SEED` | `ACTIVATE` | `ROLLBACK`). One row per activation or rollback. The seed row has `from_version` NULL.
  V18 adds `activated_by_operator_id`.
- The V18 columns are nullable and were not backfilled. NULL operator ids mean the admin key was used, or the row
  is older than V18. They have no foreign key: they record who acted, also if the account is gone later.

### Who did it

- **Signed-in operator:** the name and id come from the session. `createdBy`, `editedBy` and `activatedBy` in the
  body are ignored.
- **Admin key:** the typed label is stored, as before (`createdBy` and `editedBy` default to `admin`;
  `activatedBy` is required), and the operator id is NULL. The label is not a verified identity, and the console
  marks it "(typed name)".

Draft creation, edits, activation and rollback are written to the admin log (`POLICY_DRAFT_CREATED`,
`POLICY_DRAFT_EDITED`, `POLICY_ACTIVATED`, `POLICY_ROLLED_BACK`) with the version and sha256, never the YAML or the
note. Refused requests are not logged there.

### Protection against someone else's change

A client sends back what the admin saw, and the server refuses with **409**, changing nothing, if it no longer holds:

| Request | Fields |
|---|---|
| Edit a draft | `expectedSha256`, `expectedUpdatedAt` (also catches a change of the note alone) |
| Activate | `expectedSha256` (the version reviewed), `expectedActiveVersion` (the version in force, 0 = fail-safe default) |
| Roll back | `expectedActiveVersion`, `expectedTargetVersion` (the version the rollback would restore) |

With an operator session these fields are **required** (400 if missing). With the admin key they are **optional**, so
scripts written before V18 keep working; a value that is sent is checked. A script without them has no protection.

Activation is also refused (409) when a version's stored text does not match its stored sha256.

### Four-eyes rule

`agentshield.policy.four-eyes.enabled` (`AGENTSHIELD_POLICY_FOUR_EYES_ENABLED`, default `false`). When it is on,
activation answers **403** if:

- the signed-in admin created or last edited the version (drafts and archived versions)
- the admin key is used, because it does not say who is acting
- a draft was created or last edited with the admin key, or is older than V18, so its author is unknown. Have a
  signed-in admin copy it into a new draft

Rollback is never restricted, so one admin, or the admin key, can undo a bad policy at once.

The rule compares accounts, not people: an admin who creates a second admin account can get around it. Creating an
account is in the admin log. Only the creator and the **last** editor are checked, not everyone who edited.

### Atomic switch

The engine holds an immutable compiled snapshot in an `AtomicReference`. Activation and rollback run in a
transaction that commits **before** the new snapshot is installed. A failed activation therefore never changes
what is enforced, and a request in flight keeps the snapshot it already read. `PolicyEngineSwapTest` swaps two
policies continuously while 8 threads evaluate 400,000 requests. It checks that every result comes wholly from
one version.

### Startup

At startup (before the web server accepts requests) `PolicyService` loads the ACTIVE version and installs it.
If any of the following happens, it logs an **ERROR** and installs the bundled default
(`default-policy.yaml`) as **version 0**:

- there is no ACTIVE version, or there is more than one
- the stored text does not match its `sha256` (it was edited outside the API)
- the YAML does not validate
- the policy breaks an invariant
- the database cannot be read

The gateway never runs without a policy and never falls back to "allow all". Audit rows decided by the
fallback show `policyVersion: 0`, and `GET /api/v1/policies/active` reports it.

**Limitation (several instances):** the snapshot lives in each backend JVM. With more than one backend
instance, an activation changes only the instance that handled it. The others pick up the new ACTIVE version
when they restart.

## Admin API

Every endpoint needs an operator session or `X-Admin-API-Key`; without one the answer is 401. Every `GET` is open to
all roles. Everything else, including validate and test, needs ADMIN (403 otherwise). Input sizes are validated: YAML
at most 65,536 characters, `note` 500, `createdBy`, `editedBy` and `activatedBy` 100. Test samples have the gateway's limits (tool 255, resource 1,024).

| Method and path | Purpose | Responses |
|---|---|---|
| `GET /api/v1/policies` | All versions, newest first, without `yaml` | 200 |
| `GET /api/v1/policies/active` | The policy in force now (version 0 if the bundled fallback is in force) | 200 |
| `GET /api/v1/policies/state` | `inForceVersion`, `inForceSha256`, `failSafe`, `rollbackVersion` (null if none), `fourEyesRequired` | 200 |
| `GET /api/v1/policies/activations?limit=50` | Activation history, newest first: `fromVersion`, `toVersion`, `kind`, `activatedBy`, `activatedByOperatorId`, `activatedAt`. `limit` 1–200 | 200, 400 |
| `GET /api/v1/policies/{version}` | One version with `yaml`, the parsed `rules` and `defaultRule`, and `activationBlockedReason` (why the caller may not activate it under the four-eyes rule, else null). 0 is the bundled default | 200, 404 |
| `POST /api/v1/policies/validate` | Check text without storing it. Body: `{yaml}`. Returns `valid`, `errors` with lines, `rules`, `defaultRule`, `invariants` | 200, 400 |
| `POST /api/v1/policies` | Create a DRAFT. Body: `{yaml, note?, createdBy?}` | 201, 400, 422 |
| `PUT /api/v1/policies/{version}` | Replace a DRAFT's `yaml` and `note`. Body: `{yaml, note?, editedBy?, expectedSha256, expectedUpdatedAt}` | 200, 400, 404, 409 (not DRAFT, or changed), 422 |
| `POST /api/v1/policies/{version}/test` | Dry run. Body: a JSON array of 1–50 samples `{action, tool, resource, arguments?}` | 200, 400, 404 |
| `POST /api/v1/policies/{version}/activate` | Make a DRAFT or ARCHIVED version ACTIVE. Body: `{activatedBy?, expectedSha256, expectedActiveVersion}` | 200, 400, 403 (four-eyes), 404, 409 (already ACTIVE, or changed), 422 (invariant) |
| `POST /api/v1/policies/rollback` | Re-activate the previously ACTIVE version. Body: `{activatedBy?, expectedActiveVersion, expectedTargetVersion}` | 200, 400, 409 (no previous version, or changed), 422 |

Every version response includes `inForce`, which is true for the version whose compiled snapshot the gateway is
enforcing.

**Test (dry run).** For each sample the response gives this version's `decision`, `ruleId`, `riskScore`,
`resourceSensitivity` and `reason`. It also gives the policy in force's `activeDecision`, `activeRuleId`,
`activeRiskScore`, `activeResourceSensitivity` and `activeReason`, and a `comparison`: `SAME` when decision, score, sensitivity and reason are all equal,
otherwise `CHANGED`. It also reports what content inspection would say (`inspectionVerdict`, plus redacted
`inspectionFindings`). Inspection runs on the resource and the optional `arguments`. A DENY there means the
gateway would deny before the policy runs. The policy itself never sees `arguments`. The resource is not echoed
back; results are in request order (`index`). The response also includes the invariant results and the `sha256` of the tested text. **Nothing is
written:** no audit row, no review request, no decision token. The Risk Engine and trajectory analysis are not
simulated.

**Rollback** re-activates the `from_version` of the activation that made the current version ACTIVE. Rolling back
twice in a row therefore returns to where you started. To go back further, activate the version you want by
number.

## Console

**Policies** (under Configure) covers the whole lifecycle. Viewers and Reviewers can read everything there; the actions
need the Admin role, which the backend enforces.

- **Overview:** the version in force, who activated it, all versions, the activation history, and a warning while the
  fail-safe default (version 0) is in force.
- **Rules:** the ordered rules in words. A rule that an earlier rule always covers is marked "Never used". The check
  reports only certain cases, so an unmarked rule can still be unreachable.
- **Edit:** a new draft is a copy of any version and is stored only when saved. The server checks the text while you
  type and errors show on their line. Leaving with unsaved text asks first; the Back button cannot ask, so the text is
  kept in that browser tab and restored.
- **Add rule:** a form that inserts one rule at a chosen position. It needs rules written one per block (`- id: …`),
  and refuses other layouts instead of guessing.
- **Test:** the dry run above, with your own samples or recent ones from Activity, next to the version in force. Policy
  step only.
- **Compare:** rule changes and a line diff against the version in force.
- **Activate** shows the changes, your test, the invariants and an automatic dry run of up to 200 requests made from the
  rules of both versions. It warns when the text was not tested in this browser tab and when a checked request becomes
  less strict. These are examples, not a proof.
- **Roll back** is one button and one confirmation.

Activity details and reviews link to the rule that decided (`/policies/{version}?rule={ruleId}`).

## Worked example: a new rule for one tool

The same steps with the API, using the admin key. They need the four-eyes rule to be off.

Goal: a `terraform` tool is registered and granted EXECUTE. Under the seed policy every EXECUTE outside
admin/protected resources goes to rule `review-execute` (REVIEW, score 60). We want Terraform runs against
`infra/` reviewed with their own reason and score, and everything else unchanged.

1. **Fetch the active policy** and copy its `yaml`:

   ```bash
   curl -s -H "X-Admin-API-Key: $AGENTSHIELD_ADMIN_API_KEY" http://localhost:8081/api/v1/policies/active
   ```

2. **Add the rule after `review-admin-execute` and before `review-execute`.** The first match wins, so
   position matters:

   ```yaml
     # ... deny-secret-resources, deny-production-delete, review-delete, review-admin-execute unchanged ...
     - id: review-terraform-infra
       description: Terraform runs against infra/ always need a human.
       match:
         actions: [EXECUTE]
         tools: [terraform]
         resource:
           startsWith: ["infra/"]
       decision: REVIEW
       riskScore: 40
       resourceSensitivity: SENSITIVE
       reason: Terraform execution on infrastructure requires review.
     - id: review-execute
       # ... the remaining rules and the default, unchanged ...
   ```

   Why not first? Above `deny-secret-resources`, a Terraform EXECUTE on `infra/.env` would get this REVIEW
   rule instead of DENY. The invariant check would **not** catch that. `secrets-denied` does evaluate `.env`
   paths for the scoped tool `terraform`, but only its sample resources, and `infra/.env` is not one of them.
   Keep new rules below `deny-secret-resources` unless you really mean to override it.

3. **Create the draft:**

   ```bash
   curl -s -X POST -H "X-Admin-API-Key: $AGENTSHIELD_ADMIN_API_KEY" -H "Content-Type: application/json" \
     -d "$(jq -n --rawfile yaml policy.yaml '{yaml: $yaml, note: "Terraform infra review", createdBy: "sagar"}')" \
     http://localhost:8081/api/v1/policies
   # -> 201 {"version": 2, "status": "DRAFT", ...}
   ```

   A typo such as `decision: REVEIW` comes back as 422, with the line of the typo and the message
   `Invalid decision 'REVEIW'. Allowed: ALLOW, REVIEW, DENY.`

4. **Dry-run it:**

   ```bash
   curl -s -X POST -H "X-Admin-API-Key: $AGENTSHIELD_ADMIN_API_KEY" -H "Content-Type: application/json" \
     -d '[{"action":"EXECUTE","tool":"terraform","resource":"infra/main.tf"},
          {"action":"EXECUTE","tool":"bash","resource":"scripts/build.sh"},
          {"action":"READ","tool":"terraform","resource":"infra/.env"}]' \
     http://localhost:8081/api/v1/policies/2/test
   ```

   Expected: sample 0 gets `review-terraform-infra`, 40, `CHANGED` (active: `review-execute`, 60). Sample 1
   gets `review-execute`, `SAME`. Sample 2 gets `deny-secret-resources`, DENY, `SAME`. `invariantsPassed` is
   `true`.

5. **Activate:**

   ```bash
   curl -s -X POST -H "X-Admin-API-Key: $AGENTSHIELD_ADMIN_API_KEY" -H "Content-Type: application/json" \
     -d '{"activatedBy":"sagar"}' http://localhost:8081/api/v1/policies/2/activate
   # -> 200 {"version": 2, "previousVersion": 1, "kind": "ACTIVATE", "invariants": [...]}
   ```

   The next gateway request uses version 2. Its audit row shows `policyVersion: 2` and
   `policyRuleId: "review-terraform-infra"`.

6. **Undo if needed:** `POST /api/v1/policies/rollback` with `{"activatedBy":"sagar"}` re-activates version 1.

## Parity with the original Java rules

`default-policy.yaml` (version 1) is the original Java `if` chain written as rules. Before the Java code was
removed, both engines were run side by side over 288 requests: every action plus a null action, times 48
resources. The resources included `.env`, `.env.*`, `*.pem`, `*.key`, `secrets/`, credential and password
paths, `prod`, `production`, `admin`, `protected`, `public/`, README and docs paths, mixed case, the empty
string, null, and ordinary paths. The two engines gave the same decision, score, sensitivity and reason for
every request. That table is kept as a golden test against the YAML engine (`PolicyGoldenParityTest`, data in
`backend/src/test/resources/policies/golden-parity.csv`). The 14 original `PolicyEngineTest` cases also pass
unchanged.

Rule ids in the seed:

| Order | Rule id | Decision (score, sensitivity) |
|---|---|---|
| 1 | `deny-secret-resources` | DENY (90, CRITICAL) |
| 2 | `deny-production-delete` | DENY (95, CRITICAL) |
| 3 | `review-delete` | REVIEW (60, SENSITIVE) |
| 4 | `review-admin-execute` | REVIEW (75, SENSITIVE) |
| 5 | `review-execute` | REVIEW (60, SENSITIVE) |
| 6 | `review-sensitive-external-request` | REVIEW (75, SENSITIVE) |
| 7 | `review-external-request` | REVIEW (60, SENSITIVE) |
| 8 | `allow-public-read` | ALLOW (10, PUBLIC) |
| 9 | `allow-read` | ALLOW (10, INTERNAL) |
| 10 | `allow-public-write` | ALLOW (20, PUBLIC) |
| 11 | `allow-write` | ALLOW (20, INTERNAL) |
| — | `default` | DENY (85, SENSITIVE) |

## Limitations

- The invariants are checked on fixed samples, not proven for every resource (see above).
- Activation affects only the backend instance that handled it, until the other instances restart.
- With the admin key, names are typed labels, not authenticated identities. The four-eyes rule compares accounts, not
  people ([above](#four-eyes-rule)).
- A draft keeps only its latest text. The admin log records each edit's sha256, not what changed.
- Rules match on action, tool and resource string only. They do not see the agent, the session, the arguments
  or time of day.
