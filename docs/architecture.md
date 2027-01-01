# Architecture Overview

> **Status:** Core Security Gateway (1A) + Agent Identity, Tool Registry & Permissions (1B) + Agent Authentication, Admin API Security & Flyway Migrations (1C) + Risk Engine Gateway Integration (Phase 2 — deterministic, escalation-only; see [Risk Engine Integration](#risk-engine-integration)) + Human Review Workflow (Phase 3 — see [Human Review Workflow](#human-review-workflow)) + Audit Read API (Phase 4 — see [Audit Read API](#audit-read-api))

---

## System Overview

AgentShield is a runtime security gateway that intercepts every tool call made by an AI agent and enforces security decisions before the call reaches the target resource.

Milestone 1B changes the question the gateway answers from *"Is this action risky?"* to:

> **WHO** is requesting this action, **WHAT** tool are they using, and **WHAT** is that agent actually allowed to do — and only then, *how risky is it?*

Milestone 1C makes the **WHO** verifiable: every gateway request must be authenticated with the agent's own API key, and the administrative APIs require an admin key.

```
┌─────────────────────┐
│  Client / AI Agent  │
└─────────┬───────────┘
          │  POST /api/v1/gateway/evaluate
          │  X-Agent-API-Key: agk_live_…  (or Authorization: Bearer …)
          ▼
┌───────────────────────────────────────────────────────────────┐
│                  AgentShield Security Gateway                 │
│                                                               │
│  AgentApiKeyAuthenticationFilter (Spring Security)            │
│    missing/invalid/revoked key ──► HTTP 401 (not evaluated)   │
│                             │ authenticated agent (principal) │
│                             ▼                                 │
│  GatewayController ──► GatewayService (orchestration only)    │
│                             │                                 │
│                             ▼                                 │
│   ┌──────────────────── PermissionEngine ─────────────────┐   │
│   │ 1. Identity claim   (body agentId == caller?)         │   │
│   │ 2. Agent status     (ACTIVE?)                         │   │
│   │ 3. Tool registry    (registered? ACTIVE?)             │   │
│   │ 4. Permission grant (exists? enabled? action listed?) │   │
│   └──────────┬──────────────────────────────┬─────────────┘   │
│              │ AUTHORIZED                   │ anything else   │
│              ▼                              ▼                 │
│   ┌───────────────────────┐          DENY (risk 100)          │
│   │   ContentInspector    │               │                   │
│   │ (V13: the resource,   │               │                   │
│   │  plus any arguments)  │               │                   │
│   └──────────┬────────────┘               │                   │
│ CLEAN/REVIEW │ DENY: secret ──────────────┤ (risk 90, no      │
│              ▼                            │  Risk Engine)     │
│   ┌───────────────────────┐               │                   │
│   │     PolicyEngine      │               │                   │
│   │ resource/action risk  │               │                   │
│   └──────────┬────────────┘               │                   │
│      ALLOW / REVIEW        │ DENY         │                   │
│              │             └──────────────┤ (Risk Engine      │
│              ▼                            │  not consulted)   │
│   ┌───────────────────────┐               │                   │
│   │   RiskEngineClient    │               │                   │
│   │ (Python Risk Engine,  │               │                   │
│   │  escalation signal    │               │                   │
│   │  only — see below)    │               │                   │
│   └──────────┬────────────┘               │                   │
│              ▼                            │                   │
│   DecisionEscalator.combine(…)            │
│              │                            │
│              ▼                            │
│   TrajectoryService (escalate-only,       │
│    ALLOW→REVIEW at HIGH/CRITICAL; kill    │
│    switch agentshield.trajectory.enabled) │                   │
│      ALLOW / REVIEW / DENY                │                   │
│              └──────────────┬─────────────┘                   │
│                             ▼                                 │
│          AuditService ──► PostgreSQL ◄── RiskAssessmentService│
│                             │                                 │
│                 final decision == REVIEW?                     │
│                             │ yes                              │
│                             ▼                                 │
│                  ReviewRequestService ──► PostgreSQL           │
│                  (PENDING review_requests row; see             │
│                   Human Review Workflow below)                 │
└─────────────────────────────┬─────────────────────────────────┘
                              ▼
               Protected Tool / API / Resource
```

---

## Components

### Backend (Spring Boot 3.5.12, Java 17)

Layering: **Controller → Service → Engine → Repository**. Controllers contain no business rules;
authorization lives only in `PermissionEngine`; security policy lives only in `PolicyEngine`.

```
com.agentshield.gateway     — GatewayController, GatewayService (orchestrates permission → policy →
                              risk engine → DecisionEscalator → audit), DecisionEscalator
com.agentshield.agent       — Agent entity, AgentRepository, AgentService, AgentController
com.agentshield.tool        — Tool entity, ToolRepository, ToolService, ToolController
com.agentshield.permission  — AgentToolPermission entity + repository, PermissionService,
                              PermissionController, PermissionEngine, AuthorizationDecision
com.agentshield.security    — SecurityConfig (filter chains), Agent/Admin API key filters,
                              AgentApiKeyAuthenticator, ApiKeyGenerator, ApiKeyHasher, AuthenticatedAgent
com.agentshield.policy      — Policies as code (P1): PolicyParser (YAML -> CompiledPolicy), PolicyEngine
                              (active snapshot in an AtomicReference), PolicyInvariants (guard rails),
                              PolicyService / PolicyController (drafts, dry-run test, activate, rollback),
                              PolicyVersion / PolicyActivation entities. See docs/policies.md
com.agentshield.riskengine  — RiskEngineClient / HttpRiskEngineClient (calls the Python Risk Engine),
                              RiskAssessment, RiskFactor, RiskAssessmentRecord/Repository/Service
                              (risk_assessments persistence)
com.agentshield.review      — ReviewRequest entity, ReviewRequestRepository, ReviewRequestService
                              (state machine), ReviewRequestController (human review workflow,
                              see Human Review Workflow below)
com.agentshield.audit       — AuditLog entity, AuditRepository (+ Specification-based
                              filtering), AuditLogSpecifications, AuditService,
                              AuditController (Audit Read API, Phase 4 — see
                              Audit Read API below)
com.agentshield.alerts      — AlertPublisher (redacted event in the gateway transaction), AlertService (after
                              commit, one ChannelWorker thread and queue per channel), AlertChannel with
                              Telegram and email implementations, AlertController. See docs/alerts.md
com.agentshield.model       — ActionType, DecisionType, ResourceSensitivity, ActionOutcome, RiskTier,
                              ReviewStatus, AgentStatus, ToolStatus, ToolType, AuthorizationResult enums
com.agentshield.dto         — Request / response DTOs
com.agentshield.exception   — ResourceNotFoundException (404), ConflictException (409)
com.agentshield.config      — GlobalExceptionHandler
```

### Risk Engine (Python / FastAPI) — Phase 1 scoring implemented, Phase 2 gateway integration implemented

A standalone, independently runnable and testable service (`risk-engine/`) that computes a
deterministic, explainable risk score (0–100) and tier from an `action`/`resource` pair — see
`docs/risk-engine.md` for the scoring design. The Spring Boot backend now calls it via
`RiskEngineClient` for every request PolicyEngine has already ALLOWed or REVIEWed; see
[Risk Engine Integration](#risk-engine-integration) below. No ML is implemented in either service.
Deterministic trajectory analysis runs in the backend (see [Trajectory Analysis](#trajectory-analysis)).

### Frontend (Next.js)

The Next.js operator console has these routes: Overview, Activity, Reviews,
Agents, Tools and a CI/CD demo (`/pipeline`). Agents support registration with a one-time API key
display, lifecycle controls (suspend, reactivate, revoke, key rotation) and per-agent permission
management (grant with selected actions, revoke with confirmation). Tools support registration and
enable/disable. Light and dark themes are both defined in `frontend/src/app/globals.css`, with a
theme switcher in the header; a test checks text/background contrast in both themes.

The CI/CD demo describes the M4.1 mock simulator and shows the gateway decisions recorded for a
chosen agent. It does not run the simulator. Tools in that demo are mocks, so the page never claims
production interception.

### PostgreSQL Database

Stores agents, tools, permission grants, audit logs, risk assessments (`risk_assessments`) and
human review requests (`review_requests`). The schema is owned by **Flyway**
migrations in `backend/src/main/resources/db/migration`; Hibernate runs with
`ddl-auto=validate` and never changes the schema (see [Database Migrations](#database-migrations-flyway)).

---

## Agent Identity

An **Agent** is an AI agent registered with AgentShield.

| Field | Notes |
|-------|-------|
| `id` | UUID, generated |
| `name` | Unique, `^[a-z0-9][a-z0-9._-]{1,99}$` (lowercase only, so look-alike duplicates such as `Agent` / `agent` cannot coexist) |
| `description` | Optional, ≤ 1000 chars |
| `status` | `ACTIVE` · `SUSPENDED` · `REVOKED` |
| `createdAt` / `updatedAt` | Set automatically |

- Only `ACTIVE` agents can be authorized.
- `SUSPENDED` is reversible (`SUSPENDED → ACTIVE`).
- `REVOKED` is **terminal** — a revoked identity can never be re-activated or suspended (HTTP 409), and cannot receive new permission grants.
- Each agent has at most one active API key. Only its HMAC hash and a non-secret display prefix are stored (see [Authentication](#authentication)).

In gateway requests, `agentId` may be either the agent's **UUID** or its unique **name**, and must identify the agent that owns the API key.

---

## Authentication

### Agent API keys

| Property | Design |
|----------|--------|
| Format | `agk_live_` + 32 base62 characters from `SecureRandom` (~190 bits of entropy) |
| Issued | On `POST /api/v1/agents` and `POST /api/v1/agents/{id}/rotate-key` — returned **once**, with `Cache-Control: no-store` |
| Stored | `agents.api_key_hash` = hex `HMAC-SHA256(pepper, key)` (unique, indexed) and `agents.api_key_prefix` (e.g. `agk_live_abcd`). The plaintext is never stored or logged. |
| Presented | `X-Agent-API-Key: <key>` or `Authorization: Bearer <key>` (both at once with different values → 401) |
| Rotation | Issues a new key; the old hash is overwritten, so the old key fails immediately |
| Revocation | Setting status `REVOKED` deletes the hash — the key stops working immediately and can never be restored |

**Why HMAC-SHA256 with a pepper rather than BCrypt/Argon2 or a per-row salt?** Slow password
hashes exist to protect *low-entropy* human passwords; a 190-bit random key cannot be
brute-forced either way. A deterministic keyed hash allows an indexed lookup by hash (no need
to scan and bcrypt-compare every agent), and the pepper — held only in the application
environment — means a leaked database dump alone cannot be used to verify candidate keys.

### Agent status and authentication

| Agent status | Authenticates? | Result |
|--------------|----------------|--------|
| `ACTIVE` | yes | continues to PermissionEngine |
| `SUSPENDED` | yes | audited **DENY** `AGENT_SUSPENDED` (temporary, reversible — the credential is kept) |
| `REVOKED` | **no** (hash deleted) | **HTTP 401** |

### Admin API key

`/api/v1/agents/**`, `/api/v1/tools/**`, `/api/v1/permissions/**`, `/api/v1/reviews/**`,
`/api/v1/audit/**` and `/api/v1/policies/**` require `X-Admin-API-Key`. The configured key is compared as a SHA-256
digest with `MessageDigest.isEqual` (constant time, length-independent). Agent keys are never
accepted on admin endpoints, and the admin key is never accepted on the gateway.

Since L1 the admin key is the **break-glass** credential for scripts and emergencies. People sign in with
operator accounts (below). The key works exactly as before: no session, no cookie, no CSRF.

### Security filter chains

| Order | Paths | Credential | Role |
|-------|-------|-----------|------|
| 1 | `/api/v1/gateway/**` | agent API key | `ROLE_AGENT` |
| 2 | `/api/v1/agents/**`, `/api/v1/tools/**`, `/api/v1/permissions/**`, `/api/v1/reviews/**`, `/api/v1/audit/**`, `/api/v1/policies/**`, `/api/v1/operators/**`, `/api/v1/admin-audit/**`, `/api/v1/auth/**` | admin API key **or** operator session | `ROLE_ADMIN` (key), or the operator's `ROLE_ADMIN` / `ROLE_REVIEWER` / `ROLE_VIEWER` |
| 3 | `/actuator/health`, `/actuator/info`, `/error` | none | public |
| 3 | everything else | — | denied |

Chains 1 and 3 are stateless (no sessions or cookies), so CSRF protection is disabled there. Chain 2 is described
in [Operator login](#operator-login-l1). HTTP Basic,
form login and Spring's generated default user are disabled. 401 responses use the standard
`ErrorResponse` JSON body with a `WWW-Authenticate` header and the same message for missing,
malformed and unknown keys.

### Operator login (L1)

Full detail and the first-admin procedure: `docs/operator-login.md`.

- **Accounts:** `operators` (V16). Passwords are BCrypt (strength 12), 12–72 bytes, never logged or returned.
- **Sessions:** server-side `HttpSession` created only by `POST /api/v1/auth/login` (the old session is discarded,
  the CSRF token rotated). Cookie `HttpOnly`, `SameSite=Strict`, `Secure` whenever the request is HTTPS; over plain
  HTTP, sign-in is refused unless the host is loopback (`AGENTSHIELD_SESSION_ALLOW_PLAIN_HTTP=true` overrides).
  30 min idle timeout. `OperatorSessionFilter` re-reads the operator on every request, so a disable or role change
  applies on the next request. Spring's `SessionManagementFilter` is disabled so admin-key requests never create a
  session.
- **CSRF:** cookie-to-header (`XSRF-TOKEN` cookie, `X-XSRF-TOKEN` header), required on unsafe methods for any request
  with a session and for every `/api/v1/auth/**` call. Not required with the admin-key header, which a cross-site
  page cannot send and which never falls back to the cookie (a wrong key is 401 even with a valid session).
- **Login:** one generic 401 `Invalid email or password` for every failure; unknown emails still run a BCrypt
  comparison. After 5 failures for one email within 15 minutes, each further attempt must wait 30 s after the
  previous one (429 + `Retry-After`). In memory, per instance, lost on restart (`LoginThrottle`).
- **First admin:** with an empty `operators` table the backend logs a one-time setup token at startup (only its
  SHA-256 is kept, in memory). `POST /api/v1/auth/setup` creates the first ADMIN; afterwards it is 404.
- **Roles** (enforced in `SecurityConfig`): VIEWER = every GET; REVIEWER = VIEWER + `POST /reviews/{id}/start|approve|reject`;
  ADMIN = everything (agents, tools, grants, policies including dry-run, operators, admin log). Admin key = ADMIN.
- **Reviewer:** with a session, approve/reject record the operator's display name and ignore any `reviewer` in the
  body. With the admin key, the typed `reviewer` is required, as before.
- **Admin audit log:** `admin_audit_log`, written by `AdminAuditService` for login success/failure (email only),
  logout, setup, operator create/role/disable/enable, review approve/reject, policy activate/rollback, agent
  create/suspend/revoke/reactivate/key rotation, grant create/revoke and tool register/status. Actor is the
  operator's email or `admin-key`. `hash = SHA-256(prev_hash, at, actor, action, target, detail)` with
  length-prefixed fields (`AdminAuditHasher`); `GET /api/v1/admin-audit?verify=true` recomputes the chain and reports
  the first broken row. The chain makes edits and deletions **detectable**, not impossible: anyone with database
  write access can rewrite the whole chain from a row onward. Appends are serialized in one JVM (single backend
  instance assumed) and are best effort (a failed append is logged, the action is not undone).

### Required secrets

| Environment variable | Purpose |
|----------------------|---------|
| `AGENTSHIELD_API_KEY_PEPPER` | HMAC key for agent API key hashes (≥ 32 chars). **Changing it invalidates every agent key** — rotate all keys afterwards. |
| `AGENTSHIELD_ADMIN_API_KEY` | Admin API key (≥ 32 chars) |

The application **refuses to start** if either is missing or shorter than 32 characters; the
error message never contains the configured value. Generate values with `openssl rand -base64 48`.

## Tool Registry

A **Tool** is something an agent can invoke (e.g. `filesystem`, `database`, `github`, `http-client`, `cloud-storage`).

| Field | Notes |
|-------|-------|
| `id` | UUID |
| `name` | Unique, same naming rule as agents; referenced by `tool` in gateway requests |
| `description` | Optional |
| `toolType` | `FILESYSTEM` · `DATABASE` · `SOURCE_CONTROL` · `HTTP` · `CLOUD_STORAGE` · `SHELL` · `OTHER` |
| `status` | `ACTIVE` · `DISABLED` |

A `DISABLED` tool denies every request regardless of permissions.

## Permission Model

An **AgentToolPermission** is an explicit grant: *agent X may perform actions {A, B} using tool Y.*

- At most **one grant per (agent, tool)** pair (unique constraint).
- `allowedActions` is a set of `ActionType` values stored relationally (one row per action), not as a JSON blob — it is queryable, constraint-checked and indexable.
- `enabled = false` switches a grant off without deleting it.
- A grant on one tool never implies anything about another tool.

### Database Relationships

```
┌──────────────┐        ┌──────────────────────────────┐        ┌──────────────┐
│    agents    │ 1    N │    agent_tool_permissions    │ N    1 │    tools     │
│──────────────│────────│──────────────────────────────│────────│──────────────│
│ id (PK)      │        │ id (PK)                      │        │ id (PK)      │
│ name (UQ)    │        │ agent_id (FK → agents.id)    │        │ name (UQ)    │
│ description  │        │ tool_id  (FK → tools.id)     │        │ description  │
│ status       │        │ enabled                      │        │ tool_type    │
│ created_at   │        │ created_at / updated_at      │        │ status       │
│ updated_at   │        │ UQ (agent_id, tool_id)       │        │ created_at   │
└──────────────┘        └──────────────┬───────────────┘        │ updated_at   │
                                       │ 1                      └──────────────┘
                                       │ N
                        ┌──────────────┴───────────────┐
                        │ agent_tool_permission_actions│
                        │──────────────────────────────│
                        │ permission_id (FK)           │
                        │ action  (READ | WRITE | …)   │
                        └──────────────────────────────┘

agents also holds api_key_hash (unique, nullable) and api_key_prefix (added in V2).

audit_logs  — existing table, extended with nullable columns:
              registered_agent_id, registered_tool_id, authorization_result, authorization_reason
```

---

## Authorization Flow & Decision Hierarchy

Authentication happens first, in the Spring Security filter. Authorization is then performed by the deterministic `PermissionEngine` for the **authenticated** agent, **outside the AI agent**. The LLM never participates in, or can influence, either decision. The first failing check wins:

| # | Check | Result | Gateway decision |
|---|-------|--------|------------------|
| 0 | API key missing, malformed, unknown, rotated-out or revoked | — | **HTTP 401** (request never evaluated) |
| 1 | Authenticated agent no longer exists (defensive) | `AGENT_NOT_FOUND` | **DENY** |
| 1 | Body `agentId` is not the authenticated agent | `AGENT_IDENTITY_MISMATCH` | **DENY** |
| 2 | Agent `SUSPENDED` | `AGENT_SUSPENDED` | **DENY** |
| 2 | Agent `REVOKED` (defensive; revoked keys already fail at step 0) | `AGENT_REVOKED` | **DENY** |
| 3 | Tool not registered | `TOOL_NOT_FOUND` | **DENY** |
| 4 | Tool `DISABLED` | `TOOL_DISABLED` | **DENY** |
| 5 | No grant for (agent, tool) | `UNAUTHORIZED` | **DENY** |
| 6 | Grant disabled | `PERMISSION_DISABLED` | **DENY** |
| 7 | Action not in grant | `UNAUTHORIZED` | **DENY** |
| 8 | All checks pass | `AUTHORIZED` | → continue to content inspection |
| 8a | Content inspection (V13; V13.1: the resource on every request, plus `arguments` when sent): a secret | `AUTHORIZED` | **DENY** (`escalatedBy = INSPECTION`, risk 90; Policy, Risk Engine and trajectory not consulted; no decision token) |
| 8b | Content inspection: personal data or prompt injection | `AUTHORIZED` | Raises a policy ALLOW to **REVIEW** (`escalatedBy = INSPECTION`); a policy REVIEW/DENY keeps its own attribution |
| 9 | Policy (the ACTIVE versioned YAML policy, P1): dangerous resource/action (secrets, prod DELETE) | `AUTHORIZED` | **DENY** (Risk Engine not consulted) |
| 10 | Policy: potentially risky (non-prod DELETE, EXECUTE, EXTERNAL_REQUEST) | `AUTHORIZED` | **REVIEW** → Risk Engine may escalate to DENY |
| 11 | Otherwise | `AUTHORIZED` | **ALLOW** → Risk Engine may escalate to REVIEW/DENY |
| 12 | Final decision is not DENY: trajectory tier HIGH/CRITICAL on an ALLOW | `AUTHORIZED` | **ALLOW → REVIEW** (trajectory escalation; never DENY). See [Trajectory Analysis](#trajectory-analysis) |
| 13 | Final decision (after risk and trajectory escalation) is REVIEW | `AUTHORIZED` | A `review_requests` row is created (PENDING) — see [Human Review Workflow](#human-review-workflow) |

Key properties:

- **Policies are versioned YAML (P1).** Rows 9–11 describe the seeded policy (version 1, the original Java rules,
  identical outcomes). An admin can change the rules through `/api/v1/policies` without a restart; activation is
  refused if a guard-rail invariant fails. Each audit row records the deciding `policy_version` and
  `policy_rule_id`. Content inspection (8a/8b) is a separate step and is not part of the YAML. See
  [`docs/policies.md`](policies.md).
- **The PolicyEngine is never consulted for unauthorized requests**, so it cannot override a missing permission. It can only tighten (REVIEW / DENY) what authorization already permitted.
- **The Risk Engine is never consulted after a DENY** (from either PermissionEngine or PolicyEngine) — see [Risk Engine Integration](#risk-engine-integration). It can only escalate an ALLOW or REVIEW, never grant or downgrade.
- **Trajectory analysis is also escalate-only.** It runs after the Risk Engine, only when the decision is not already DENY. It can change an ALLOW to REVIEW and nothing else. It never produces DENY and never downgrades a decision. See [Trajectory Analysis](#trajectory-analysis).
- **Content inspection** runs after authorization and before policy. It inspects the resource string on every request (V13.1) and the `arguments` when they are sent; with no arguments and a clean resource the row records `CLEAN` and `[]`. It never lowers a decision. Findings are stored redacted (category, type, JSON path, preview such as `AKIA… (20 chars)`); raw argument values are never persisted, logged or returned. The decision token carries an `args` claim (SHA-256 of the canonical arguments), and redeem rejects different arguments. `POST /api/v1/gateway/inspect` scans tool output and returns it with each finding replaced by `[REDACTED:<TYPE>]`. Each detector can be switched off with `agentshield.inspection.<name>.enabled=false`, and the whole stage with `agentshield.inspection.enabled=false`. In tool output, an instruction-override phrase is redacted to the end of its sentence or line (at most 1,000 more characters, never past the end of a JSON string); what is detected and the verdict do not depend on this.
- **JSON escapes** (`JsonEscapes`). Tool output, or a file an agent writes, is often JSON text, where the `n` of `\n` touches the next word and breaks a detector's word boundary. Every detector therefore scans the original text and, in addition, one decoded view per nesting level (at most 5; linear passes), which covers `\n`, `\r`, `\t`, `\uXXXX`, escaped quotes and escaped hidden characters. This applies to tool output, to every argument value and field name, and to the resource, with the same verdicts. The arguments that are sent, their hash and the decision token are unchanged. Hits are mapped back to whole escape sequences, so redacted JSON stays valid.
- **Source code and regular expressions.** Decoding turns string literals into text, so two hits are ignored when they are seen *only* in a decoded view: a password or token whose value consists of placeholders, references or regular expression parts (`{settings.db_password}`, `${API_TOKEN}`, `[A-Za-z0-9_]{20`). A character class that holds a text (`[0-9hunterTr0ub4dor3x]`: many single letters and digits, or ones its ranges already cover) does not count as one, and a bidirectional control inside a character class without readable text (`[\u202A-\u202E]`). The scan of the original text ignores nothing.
- **Resource secrets.** When inspection denies a request, every secret in the resource is redacted on the audit row, whatever the recorded findings say (they are capped at 50).
- **Content preview (V17).** When the final decision is REVIEW, `ArgumentPreviewBuilder` stores a redacted copy of the arguments in `review_requests.arguments_preview`, so the approver can read what will be sent. It uses every inspection detector over keys and values, including detectors switched off for inspection, also looks through JSON escapes in a value, and redacts before it cuts (10,000 characters per value, 20,000 in total, 100 values; the hidden amount is recorded). A value containing a secret is replaced as a whole. Only `GET /api/v1/reviews/{id}` returns it, to signed-in operators and the admin key: never lists, agent endpoints, audit rows or logs. If it cannot be built, the review is still created with status `UNAVAILABLE`. Switch: `agentshield.review.content-preview.enabled` (env `AGENTSHIELD_REVIEW_CONTENT_PREVIEW_ENABLED`, default true). Text that no detector recognises is stored as it is.
- **Authorization denials** are returned with `riskScore = 100` and recorded with `resourceSensitivity = CRITICAL` (fail-closed maximum). These values describe the authorization failure; the resource itself was not classified.
- Every response includes `authorizationResult`, and every decision — authorization, policy, or risk-escalated — is written to `audit_logs`.
- **Impersonation is blocked and audited:** an agent that authenticates with its own key but claims another agent's `agentId` gets `AGENT_IDENTITY_MISMATCH`. It can never borrow the other agent's permissions.

## Risk Engine Integration

The Risk Engine (`risk-engine/`, Python/FastAPI) is a **risk signal, not an authorization
authority**. `GatewayService` calls it, via `RiskEngineClient`, only when PolicyEngine has
already returned ALLOW or REVIEW for an authorized request — never for a DENY, since a DENY
is already final and the Risk Engine could not change it anyway.

```
PolicyEngine result (ALLOW or REVIEW)
        │
        ▼
RiskEngineClient.assessRisk(action, resource, resourceSensitivity)
   ├─ success  → RiskAssessment(riskScore, riskTier, factors, reason, engineAvailable=true)
   └─ failure  → RiskAssessment.unavailable(): score=65, tier=HIGH,
                 reason="risk_engine_unavailable", engineAvailable=false
        │            (timeout, connection failure, HTTP error, or an unparsable response —
        │             never thrown as an exception, and never treated as zero risk)
        ▼
DecisionEscalator.combine(existingDecision, riskTier)   — escalate-only:
   existing ALLOW:  LOW/MEDIUM → ALLOW,  HIGH → REVIEW,  CRITICAL → DENY
   existing REVIEW: LOW/MEDIUM → REVIEW, HIGH → REVIEW,  CRITICAL → DENY
   existing DENY:   always → DENY (not reachable here — DENY already short-circuited)
        │
        ▼
final decision ── audited (audit_logs, unchanged schema) ── risk assessment persisted
                                                              (risk_assessments, correlated
                                                               by request_id)
```

- **Escalation only.** `DecisionEscalator` can never turn a DENY into REVIEW/ALLOW, or a REVIEW
  into ALLOW. `EvaluationResponse.riskScore` remains PolicyEngine's own score, unaffected by the
  Risk Engine; the Risk Engine's own score/tier are exposed separately as `riskTier` and
  `riskEngineAvailable` (both `null` when the Risk Engine was not consulted).
- **Fails safe, never open.** `HttpRiskEngineClient` catches every failure mode (timeout,
  connection failure, non-2xx HTTP status, or a response it cannot parse into a valid
  `RiskAssessment`) and returns the approved fallback (`score=65`, `tier=HIGH`,
  `reason="risk_engine_unavailable"`, `engineAvailable=false`) instead of throwing or defaulting
  to "no risk". Combined with an existing ALLOW, this fallback escalates to REVIEW.
- **Timeout is enforced on the wire**, not just configured: `agentshield.risk-engine.timeout-ms`
  (default 1000) sets both the connect and read timeout on the underlying
  `SimpleClientHttpRequestFactory`. A timeout or connection error is retried
  `agentshield.risk-engine.max-retries` times (default 1, allowed 0–3) after a 100 ms pause; an HTTP
  error status or an unreadable answer is not retried. With the defaults a slow engine costs at most
  about 2 × 1000 ms + 100 ms before the fallback. (The default was 300 ms with no retry until M1.1;
  under CPU load the engine missed it and harmless READs went to review.)
- **Configuration:** `agentshield.risk-engine.url` (env `RISK_ENGINE_URL`, default
  `http://localhost:8000`), `agentshield.risk-engine.timeout-ms` (env `RISK_ENGINE_TIMEOUT_MS`,
  default `1000`) and `agentshield.risk-engine.max-retries` (env `RISK_ENGINE_MAX_RETRIES`, default `1`).
- **On the audit row (V14):** the engine's score, tier and `risk_engine_available` are also stored on
  the `audit_logs` row, so Activity can show the effective score (the highest of the policy, Risk
  Engine and trajectory scores, the same number the review shows) and say when the engine did not
  respond and the gateway failed safe. `risk_score` keeps its meaning: the policy result's score.
- **Persistence:** every Risk Engine consultation (successful or fallback) is persisted to
  `risk_assessments` (id, request_id, risk_score, risk_tier, factors as JSON text, reason,
  engine_available, created_at), correlated with the `audit_logs` row for the same request via
  `request_id`. The factor breakdown lives only here, not duplicated into `audit_logs`.
- **Out of scope for this integration:** ML/anomaly detection, caching, retries, and async
  processing — all future work, not implemented. Session-history analysis is a separate gateway
  stage (see [Trajectory Analysis](#trajectory-analysis)), not part of the Risk Engine.

## Trajectory Analysis

Trajectory analysis looks at a session's recent history and raises the decision when the sequence
of requests looks like a risky pattern. It is a deterministic, rule-based signal implemented in
`backend/.../trajectory/` (`TrajectoryEvaluator`, `TrajectoryService`). It is **not** machine
learning, and its thresholds and points are fixed constants, not values tuned on data.

**Inputs.** For each gateway evaluation that reaches this stage, `TrajectoryService` reads the
most recent **10** `audit_logs` rows (`HISTORY_WINDOW = 10`) with the same `session_id` and the same
`registered_agent_id`, newest first. The second filter uses the **authenticated** agent, not the
`agentId` claimed in the body, so one agent's requests cannot be counted in another agent's history.
The lookup is served by the V7 index `idx_audit_logs_session_agent_timestamp`. The candidate is the
current request (action, tool, resource sensitivity, and the policy decision).

**Factors.** Each factor is independent. The score is the sum of triggered factors, capped at 100.

| Factor | Condition | Points |
|--------|-----------|--------|
| `DENIAL_DENSITY` | At least 2 prior DENY decisions in the window | 10 per denial, capped at 30 |
| `SENSITIVE_READ_THEN_EGRESS` | Candidate is `EXTERNAL_REQUEST` and the window contains a READ of a SENSITIVE or CRITICAL resource | 40 |
| `ACTION_ESCALATION` | Candidate is DELETE, EXECUTE or EXTERNAL_REQUEST, the window is non-empty, and no earlier event in the window was DELETE, EXECUTE or EXTERNAL_REQUEST | 20 |
| `TOOL_FAN_OUT` | At least 4 distinct tools across the window plus the candidate | 15 |
| `BURST_RATE` | At least 5 window events in the 60 seconds before the candidate | 15 |

**Tiers.** LOW 0–29, MEDIUM 30–59, HIGH 60–79, CRITICAL 80–100 (`trajectory_tier` uses the same
labels as the Risk Engine, but it is a separate score and is stored in separate columns).

**Decision rule (escalate-only).** `DecisionEscalator.combineTrajectory` changes a decision only when
all of the following are true:

- the decision before trajectory is ALLOW, and
- the trajectory tier is HIGH or CRITICAL.

The result is REVIEW. Trajectory never produces DENY, never changes a REVIEW or DENY, and never changes
a DENY back. The policy and risk scores are not modified: `riskScore` on the response and in the audit
row stays what PolicyEngine and the Risk Engine computed. The trajectory score is stored separately.

**Where it does not run.**

- The decision is already DENY (from authorization, policy, or the Risk Engine): trajectory is skipped
  and recorded as not evaluated.
- No verified registered agent: skipped and recorded as not evaluated.
- Kill switch off: skipped, with no history read.

**Attribution (`audit_logs.escalated_by`).** Each audit row records which stage changed the decision:

| Value | Meaning |
|-------|---------|
| `NONE` | Nothing changed the decision after the policy stage. A REVIEW or DENY that already existed is recorded as `NONE` and is never attributed to trajectory. |
| `RISK_ENGINE` | The Risk Engine changed the decision. |
| `TRAJECTORY` | Trajectory changed an ALLOW to REVIEW. Requires a non-null `trajectory_tier` (a database CHECK enforces this). |
| `NULL` | Not recorded. The row was written before V9. This is not the same as `NONE`. |

**Storage.** `audit_logs` has `trajectory_score`, `trajectory_tier`, `trajectory_reason` and
`escalated_by` (V9). `review_requests` has `trajectory_score`, `trajectory_tier` and
`trajectory_reason` (V8). A NULL trajectory field means "not evaluated", and a score of 0 means
"evaluated, no signal". The two are different.

**Failure handling.** A failure in the history lookup or the evaluator is caught and logged at ERROR
with the `requestId`. The request is recorded as not evaluated, and the existing decision is kept. Only
`RuntimeException` is caught. `Error`, including fatal JVM errors, is never swallowed, so a fatal error
fails the request rather than producing a silent decision.

**Kill switch.** `agentshield.trajectory.enabled`, set from the environment variable
`AGENTSHIELD_TRAJECTORY_ENABLED`. The default is `true`.

- `true` (default): trajectory analysis runs as described above.
- `false`: `TrajectoryService.evaluate` returns "not evaluated" immediately. It performs no history
  read and no evaluation. Decisions are exactly what they would be without trajectory analysis, so
  existing decisions are preserved. Audit rows record NULL trajectory fields, and `escalated_by` is
  `NONE` or `RISK_ENGINE`.

**Limitations.**

- **Cooperative enforcement.** The gateway is the only path AgentShield controls. A tool that the
  agent calls directly, without going through `/api/v1/gateway/evaluate`, is not seen by trajectory
  analysis or by any other gateway check. Decision tokens (see "Enforcement: decision tokens and the
  command guard") make a guarded command depend on a real, unspent decision, but they do not stop an
  agent that bypasses the guard.
- **Bounded window.** Only the last 10 audit rows for the session are considered. Older behaviour
  is invisible, and a sequence longer than 10 requests can be missed.
- **Client-supplied session identity.** `sessionId` comes from the request body. Each agent chooses
  its own sessions, so an agent that rotates session IDs starts with an empty history. This is
  per-agent containment, not an identity guarantee. History is scoped to the verified agent, so
  other agents' sessions are never read.
- **Deterministic rules, not ML.** The factors, points and thresholds are fixed constants. They have
  not been calibrated against labelled data, and no accuracy or false-positive rate is claimed.
- **Concurrency.** Requests in the same session that run at the same time may not see each other's
  audit rows, so their history can be incomplete.
- **Escalation only.** Trajectory can raise an ALLOW to REVIEW, which a human then decides. It cannot
  block a request on its own.
- **Audit coverage.** Requests rejected with 401 are not audited (see [Audit](#audit)), so they never
  enter a session's history.

### Verification

- **Unit:** `TrajectoryEvaluatorTest` (each factor, tier boundaries, cap at 100), `EscalationSourceTest`
  (attribution rules), `TrajectoryServiceTest` (failure handling: lookup and evaluator failures are caught,
  `Error` propagates).
- **Gateway:** `TrajectoryAttributionGatewayTest`, `TrajectoryKillSwitchGatewayTest`,
  `TrajectoryFailureGatewayTest`, `TrajectoryKillSwitchTest`.
- **Persistence:** `AuditTrajectoryConstraintTest` and `ReviewTrajectoryConstraintTest` exercise the V8 and
  V9 CHECK constraints with raw SQL. `AuditSessionHistoryRepositoryTest` checks session and agent isolation
  and the V7 index. `DatabaseMigrationTest` checks that V1–V9 apply and that none are pending.
- **API:** `AuditTrajectoryApiTest` and `ReviewTrajectoryApiTest` check the serialized fields and the
  null-versus-zero distinction.
- **Frontend:** `frontend/src/lib/trajectory/model.test.ts` and `frontend/src/lib/alerts/model.test.ts`
  cover attribution, legacy NULL rows and invalid values. Component rendering was checked in a browser
  against mocked API data, not by unit tests.

Most backend tests run on the in-memory H2 profile. The PostgreSQL-only test
`AgentLifecycleConcurrencyIntegrationTest` is skipped unless `AGENTSHIELD_PG_TEST_URL` is set. To run the
backend suite against PostgreSQL, point the Spring datasource (`SPRING_DATASOURCE_URL`, `_USERNAME`,
`_PASSWORD`, `_DRIVER_CLASS_NAME`, `SPRING_JPA_DATABASE_PLATFORM`, `SPRING_JPA_PROPERTIES_HIBERNATE_DIALECT`)
at a disposable database, and set `AGENTSHIELD_PG_TEST_URL`, `AGENTSHIELD_PG_TEST_USER` and
`AGENTSHIELD_PG_TEST_PASSWORD`. `PostgresTestDatabaseGuard` refuses any database whose name does not end
in `_test`. Each Spring context opens its own connection pool, so a PostgreSQL server with the default
`max_connections` of 100 can refuse connections during a full run. Raise `max_connections` on the
disposable server before running the full suite.

## Human Review Workflow

Phase 3 adds a minimal persistent workflow for the `REVIEW` decisions the gateway already
produces. It is purely downstream of the existing decision: it cannot be reached by, and
cannot influence, an `ALLOW` or `DENY`.

```
GatewayService: final decision (after DecisionEscalator)
        │
   ┌────┼────────────┬─────────────────┐
   │    │            │                 │
 ALLOW  DENY       REVIEW              │
   │    │            │                 │
(unchanged)   ReviewRequestService.createReviewRequest(...)
              → review_requests row, status = PENDING
                      │
      POST /api/v1/reviews/{id}/start   (admin API key)
                      ▼
                  IN_REVIEW
                 ╱         ╲
  POST .../approve       POST .../reject
         ▼                      ▼
     APPROVED                REJECTED        (both terminal — immutable)
```

- **State machine (strict):** `PENDING → IN_REVIEW → APPROVED` or `PENDING → IN_REVIEW → REJECTED`.
  There is no `PENDING → APPROVED/REJECTED` shortcut. `APPROVED` and `REJECTED` are terminal —
  any further transition attempt (including re-`start`) is rejected. Enforced in
  `ReviewRequestService.transition(...)`, throwing `InvalidReviewStateException` (HTTP 400) on
  violation.
- **Creation (gateway-only).** `GatewayService` creates a review request if, and only if, the
  final decision (after `DecisionEscalator`) is `REVIEW` — never for `ALLOW` or `DENY`. There is
  no API to create one directly. Creation is idempotent on `request_id`
  (`review_requests.request_id` is also DB-unique): re-processing the same `request_id` returns
  the existing row rather than creating a duplicate.
- **Security invariant: review can never downgrade a DENY.** The review workflow only ever
  operates on requests that already reached `REVIEW`; `APPROVED`/`REJECTED` are human decisions
  *about* a review item, not an authorization re-evaluation, and nothing in this workflow can
  turn a `DENY` into an `ALLOW` or even touch a `DENY`'d request — `DecisionEscalator`'s DENY
  short-circuit (see [Risk Engine Integration](#risk-engine-integration)) runs entirely before
  this workflow is ever reached.
- **Relationship to `AuditLog` / `RiskAssessment`:** all three are correlated by the same
  `request_id` generated once per gateway evaluation. `audit_logs` records the final decision
  that triggered the review; `risk_assessments` records the Risk Engine's factor breakdown that
  may have driven the escalation; `review_requests` records the human workflow's own lifecycle
  on top of that already-decided `REVIEW`. None of the three duplicates the others' detail.
- **`riskScore`/`riskTier` on `ReviewRequest`** are the **effective** values: the higher of the
  Risk Engine assessment and the trajectory assessment (`max` of the scores, the higher tier). They
  are not PolicyEngine's static score, so a reviewer sees one risk signal. A trajectory escalation
  can therefore raise a review's stored score above the Risk Engine's own score. The Risk Engine's
  own record stays in `risk_assessments`, and the trajectory signal is stored separately in
  `trajectory_score`, `trajectory_tier` and `trajectory_reason`, so the reviewer can see what caused
  the escalation (see [Trajectory Analysis](#trajectory-analysis)).
  `originalDecision` is the PolicyEngine decision *before* risk escalation (`ALLOW` or
  `REVIEW` — never `DENY`), so a reviewer can tell at a glance whether this item reached REVIEW
  by direct policy rule or by risk escalation of an otherwise-ALLOWed action.
- **API:** `GET /api/v1/reviews/{id}`, `GET /api/v1/reviews?status=PENDING`,
  `POST /api/v1/reviews/{id}/start`, `POST /api/v1/reviews/{id}/approve`,
  `POST /api/v1/reviews/{id}/reject` — see `docs/api-design.md`. Secured by the existing admin
  API key convention (`ROLE_ADMIN`, same filter chain as `/agents`, `/tools`, `/permissions`) —
  this is an operator action, not an agent action, so no new authentication mechanism was added.
- **`EvaluationResponse.reviewRequestId`** is set only when the final decision is `REVIEW`;
  `null` for `ALLOW`/`DENY`. Additive, backward-compatible field.
- **Out of scope for this workflow:** notifications to the agent (reviewers can get alerts, see
  `docs/alerts.md`), authenticated reviewer identity/RBAC (the
  reviewer name is typed by the operator; the single shared admin key is reused as-is), and any
  server-side re-invocation of the protected tool. The agent runs the tool itself after a claim.

### Closing the loop: agent read and claim (Phase B3)

Before B3 an approval only changed a row. Now the agent that made the request can learn the
outcome and, if approved, claim permission to run **that exact operation once**.

```
Agent (agent API key)            Gateway / ReviewRequestService               Operator (admin API key)
  │ POST /gateway/evaluate ─────▶ final decision REVIEW
  │                               review_requests row: PENDING,
  │                               registered_agent_id = AuthorizationDecision.agentId() (verified),
  │                               expires_at = created_at + agentshield.review.ttl-minutes (30)
  │ ◀── 200 {decision: REVIEW, reviewRequestId}
  │
  │ GET /gateway/reviews/{id} ──▶ 200 {status: PENDING, expiresAt, ...}   (poll)
  │                                                                ◀── POST /reviews/{id}/start
  │                                                                ◀── POST /reviews/{id}/approve
  │                                                                     {reviewer, note?}
  │ GET /gateway/reviews/{id} ──▶ 200 {status: APPROVED, reviewer, note, consumed: false}
  │ POST /gateway/reviews/{id}/claim
  │                          ──▶ UPDATE review_requests SET consumed_at = now
  │                               WHERE id = ? AND registered_agent_id = caller
  │                                 AND status = 'APPROVED' AND consumed_at IS NULL AND expires_at > now
  │ ◀── 200 {tool, action, resource, requestId}    (1 row updated)
  │     409 not approved / expired / already claimed   (0 rows updated)
  │ agent checks tool/action/resource == what it intended, then runs it; any mismatch fails closed
```

- **Ownership is the verified agent.** `registered_agent_id` comes from the API-key-authenticated
  caller via `AuthorizationDecision.agentId()`, never from the `agentId` in the request body. The
  agent endpoints compare it with the authenticated principal. Another agent, an unknown id and a
  review with no registered agent all get the same **404**, so a review's existence is not revealed.
- **Same authentication.** `/api/v1/gateway/reviews/**` falls under the existing gateway security chain
  (agent API key, `ROLE_AGENT`). An admin key there is rejected with 401, and an agent key on
  `/api/v1/reviews/**` is rejected with 401, as before.
- **Exactly once.** The claim is a single conditional `UPDATE ... WHERE consumed_at IS NULL` (portable
  JPQL). The database applies it under a row lock, so of two concurrent claims at most one updates a
  row. A database that reports the conflict as an error instead of waiting is treated as a lost claim
  (409). `ReviewLoopIntegrationTest.concurrentClaimHasOneWinner` races 4 claims, 10 times, on H2.
- **Exact operation.** The claim returns the stored `tool`, `action` and `resource` of the reviewed
  request and nothing else. A claim is not a permission grant, does not change `agent_tool_permissions`,
  and does not affect any future gateway decision. The simulator refuses to run anything whose
  tool/action/resource differs from the claim.
- **Claim audit row (V14).** A successful claim writes one `audit_logs` row in the same transaction as
  the `UPDATE`: decision `ALLOW`, the claimed tool, action and resource, reason `Approved by <reviewer>;
  claimed once by the agent.`, and `claimed_request_id` = the original request id. It has its own
  `request_id`, so `GET /api/v1/audit/{requestId}` still returns one row per request. A refused claim
  writes nothing. Activity shows the row as **Approval claimed**. It is left out of trajectory history
  (a claim repeats a request already in the session) and out of pipeline runs. How claims work is
  unchanged.
- **Expiry.** `expires_at = created_at + agentshield.review.ttl-minutes` (env
  `AGENTSHIELD_REVIEW_TTL_MINUTES`, default 30). Start, approve, reject and claim on an expired review
  answer **409**. Responses carry `expired`, computed from the injected `Clock` when the response is built.
- **Decision bodies.** Approve takes `{reviewer, note?}`; reject takes `{reviewer, note}`. `reviewer` is
  1–100 characters and `note` at most 1000 (400 otherwise). Both are stored (`reviewer`, `decision_note`)
  and shown to the agent and in admin responses.
- **Strict state machine unchanged.** An invalid transition is still 400 (`InvalidReviewStateException`).
  Expiry (409) is checked only while the review is in the status the action starts from, so terminal
  reviews keep their 400 transition error.
- **Not audited.** Operator decisions and claims are stored on the review row, but there is still no
  admin-action audit trail and a claim does not write an `audit_logs` row.

## Audit

Each gateway evaluation writes one `audit_logs` row containing the original request fields (`agentId`, `tool`, `action`, `resource`, …), the final `decision`/`actionOutcome`/`riskScore`/`reason`, and:

| Column | Meaning |
|--------|---------|
| `registered_agent_id` | UUID of the **authenticated** agent. `agent_id` keeps the claimed value from the request body, so impersonation attempts show both. |
| `registered_tool_id` | UUID of the resolved tool (null if unknown or not reached) |
| `authorization_result` | `AuthorizationResult` value |
| `authorization_reason` | Human-readable reason from `PermissionEngine` |
| `trajectory_score` / `trajectory_tier` / `trajectory_reason` | Trajectory signal (V9). NULL means not evaluated. See [Trajectory Analysis](#trajectory-analysis) |
| `escalated_by` | `NONE`, `RISK_ENGINE` or `TRAJECTORY` (V9). NULL means not recorded (rows written before V9) |
| `policy_version` / `policy_rule_id` | The policy version and rule that decided (V15). `default` when no rule matched; version 0 is the bundled fail-safe default. Both NULL when the policy did not decide (authorization or inspection denial, output inspection, approval claim) and on rows before V15 |

The new columns are nullable, so rows written before Milestone 1B remain valid. No credentials or secrets are stored.

Requests rejected with **401 are not written to `audit_logs`**: they are refused before the request body is parsed or validated, so there is no trustworthy request to record. They are logged at `WARN` by the authentication filters (path, remote address and reason — never the key).

## Audit Read API

Phase 4 exposes the `audit_logs` table written by `AuditService.recordEvaluation` through a
read-only admin API. There is no write endpoint — every row is still created exclusively by
`GatewayService` during gateway evaluation; this phase adds query access only.

```
GET /api/v1/audit/{requestId}   — single-row correlation lookup
GET /api/v1/audit?agentId=&decision=&authorizationResult=&from=&to=&page=&size=
                                 — paginated, filterable list (default order: timestamp DESC)
```

- **`requestId` is the correlation key**, the same UUID generated once per gateway evaluation
  and shared with `risk_assessments` and `review_requests` (see [Risk Engine
  Integration](#risk-engine-integration) and [Human Review Workflow](#human-review-workflow)).
  `GET /api/v1/audit/{requestId}` looks up by this value, not by the row's own `id` — an
  operator investigating a `reviewRequestId` or a `risk_assessments` row can follow the same
  `requestId` straight to its audit record. `AuditRepository.findByRequestId(...)` returns
  `Optional<AuditLog>` (not a list): `AuditService.recordEvaluation` is called exactly once per
  gateway evaluation (see `GatewayService.evaluateRequest`), so at most one row exists per
  `requestId`. An unknown `requestId` is a `404`; a malformed (non-UUID) one is a `400`.
- **Filtering** uses `JpaSpecificationExecutor` (`AuditLogSpecifications`) rather than a
  combinatorial set of derived repository method names, since `agentId`, `decision`,
  `authorizationResult`, and a `from`/`to` timestamp range are all optional and independent —
  each contributes a predicate only when present, composed with `Specification.allOf(...)`.
- **Pagination is mandatory and bounded.** `page` (`>= 0`) and `size` (`1..100`) are validated
  at the controller (`@Validated` + `@Min`/`@Max` on `@RequestParam`); out-of-range values are
  rejected with `400` before reaching the database, rather than being silently clamped.
- **Sort order is fixed, not client-controlled.** The list query always orders by
  `timestamp DESC`; there is no `sort` query parameter. This is deliberate: accepting an
  arbitrary client-supplied sort field would let a caller turn any entity property into a sort
  expression. Operators needing a different order have no override in this phase.
- **Indexing (`V6__add_audit_logs_indexes.sql`):** `audit_logs` previously had no indexes
  beyond its primary key. V6 adds indexes on `request_id` (the correlation lookup), `agent_id`
  (the most common equality filter) and `timestamp` (the default sort column and the
  `from`/`to` range filter). No composite `(decision, timestamp)` index was added — `decision`
  has only 3 possible values, too low a cardinality to usefully narrow a scan beyond what the
  `timestamp` index already provides for the default-sorted query; one can be added later if a
  real workload demonstrates the need.
- **No field redaction needed.** `AuditLogResponse` exposes every persisted `AuditLog` field
  as-is: `AuditService.recordEvaluation` never persists the inbound request's `metadata` map,
  API keys, or any other credential (see [Audit](#audit) above) — only
  `agentId`/`sessionId`/`tool`/`action`/`resource` and the resulting decision are written — so
  there is nothing secret in the entity to filter out of the response.
- **Security:** `/api/v1/audit/**` is on the existing admin filter chain (`ROLE_ADMIN`,
  `X-Admin-API-Key`) — the same convention as `/agents`, `/tools`, `/permissions` and
  `/reviews`. An agent API key, or no key at all, is rejected with `401` before the controller
  runs. This is an operator action, not an agent action, so no new authentication mechanism
  was introduced.
- **API:** see `docs/api-design.md`'s "Audit Log" section for the full request/response shapes.
- **Out of scope for this phase:** a dashboard or any UI, trajectory/behavioral analysis, ML,
  the simulator, and any change to gateway authorization behavior or to the human review
  workflow's own state machine — all untouched by this phase.

---

## Database Migrations (Flyway)

| Version | Script | Change |
|---------|--------|--------|
| V1 | `V1__init_schema.sql` | Baseline schema: `agents`, `tools`, `agent_tool_permissions`, `agent_tool_permission_actions`, `audit_logs`. Mirrors the schema Hibernate previously generated, including enum CHECK constraint names. |
| V2 | `V2__add_agent_api_keys.sql` | `agents.api_key_hash` (unique) and `agents.api_key_prefix` |
| V3 | `V3__add_identity_mismatch_authorization_result.sql` | Adds `AGENT_IDENTITY_MISMATCH` to the `audit_logs.authorization_result` CHECK constraint |
| V4 | `V4__add_risk_assessments.sql` | New `risk_assessments` table (Risk Engine Phase 2 integration): `id`, `request_id`, `risk_score`, `risk_tier`, `factors` (JSON text), `reason`, `engine_available`, `created_at`, plus an index on `request_id` |
| V5 | `V5__add_review_requests.sql` | New `review_requests` table (Human Review Workflow, Phase 3): `id`, `request_id` (unique), `agent_id`, `session_id`, `tool`, `action`, `resource`, `resource_sensitivity`, `risk_score`, `risk_tier`, `original_decision`, `status`, `reason`, `created_at`, `updated_at`, `reviewed_at`, plus indexes on `status` and `created_at` |
| V6 | `V6__add_audit_logs_indexes.sql` | Audit Read API (Phase 4): adds indexes on `audit_logs.request_id`, `audit_logs.agent_id` and `audit_logs.timestamp` — no schema/column changes, `audit_logs` previously had no indexes beyond its primary key |
| V7 | `V7__add_audit_logs_session_agent_index.sql` | Trajectory analysis (M4.3): composite index `idx_audit_logs_session_agent_timestamp` on `audit_logs (session_id, registered_agent_id, timestamp)` for the 10-row history lookup. Additive only |
| V8 | `V8__add_review_request_trajectory.sql` | Trajectory analysis: `review_requests.trajectory_score` (0–100 CHECK), `trajectory_tier` (CHECK), `trajectory_reason` (VARCHAR 1000). All NULL on existing rows |
| V9 | `V9__add_audit_logs_trajectory.sql` | Trajectory analysis: `audit_logs.trajectory_score`, `trajectory_tier`, `trajectory_reason`, `escalated_by` with CHECKs. Also a CHECK that a `TRAJECTORY` escalation has a non-null tier. Existing rows keep NULL in all four columns |

| V10 | `V10__add_review_request_resolution.sql` | Human-review loop (B3): `review_requests.registered_agent_id` (UUID), `reviewer` (VARCHAR 100), `decision_note` (VARCHAR 1000), `consumed_at`, `expires_at` (NOT NULL after backfill), and a CHECK that only an `APPROVED` review can be consumed. Backfill: `registered_agent_id` from the `audit_logs` row with the same `request_id`; `expires_at = created_at + 30 minutes` |

| V11 | `V11__add_review_request_escalated_by.sql` | Review attribution (F5.1): `review_requests.escalated_by` (VARCHAR 20, same CHECK values as `audit_logs.escalated_by`: `NONE`, `RISK_ENGINE`, `TRAJECTORY`; NULL = not recorded). Written by the gateway with the same value as the audit row. Backfill: from the `audit_logs` row with the same `request_id` |

| V12 | `V12__add_decision_redemptions.sql` | Decision tokens (E1): `decision_redemptions` (`jti` UUID PK = gateway request id, `registered_agent_id` UUID NOT NULL, `tool`, `action` with CHECK, `resource_hash` VARCHAR(64), `redeemed_at`) and index `idx_decision_redemptions_agent`. The primary key makes each token redeemable once |

| V13 | `V13__add_content_inspection.sql` | Content inspection: `audit_logs.inspection_verdict` and `inspection_findings` (redacted JSON), `review_requests.inspection_findings` and `args_sha256`, and `INSPECTION` added to both `escalated_by` CHECKs |

| V14 | `V14__add_audit_risk_engine_available.sql` | M1.1: `audit_logs.risk_engine_score`, `risk_engine_tier`, `risk_engine_available` (the Risk Engine's own result; all three NULL when it was not consulted, CHECK that they are set together) and `claimed_request_id` (set only on an "approval claimed" row, indexed). Backfill: the Risk Engine columns from `risk_assessments` for the same `request_id` |

| V16 | `V16__add_operators.sql` | Operator login (L1): `operators` (email unique and lower-case by CHECK, display_name, BCrypt password_hash, role ADMIN/REVIEWER/VIEWER, status ACTIVE/DISABLED, created_at, last_login_at) and `admin_audit_log` (identity id, at, actor, action, target, detail, prev_hash, hash unique), a SHA-256 hash chain (see [Operator login](#operator-login-l1)) |
| V17 | `V17__add_review_arguments_preview.sql` | Content preview for the approver: `review_requests.arguments_preview` (redacted JSON, nullable; NULL on reviews created before V17). No backfill: raw arguments were never stored |
| V18 | `V18__add_policy_operator_identity.sql` | Policies in the console: `policy_versions.created_by_operator_id`, `last_edited_by`, `last_edited_by_operator_id`, `last_edited_at`, and `policy_activations.activated_by_operator_id`. All nullable, no foreign keys, no backfill |

| V15 | `V15__add_policy_versions.sql` | Policies as code (P1): `policy_versions` (version unique, YAML, sha256, status DRAFT/ACTIVE/ARCHIVED, note, created_by, timestamps), `policy_activations` (from/to version with foreign keys, activated_by, kind ACTIVATE/ROLLBACK), `audit_logs.policy_version` and `policy_rule_id` (CHECK: set together). Exactly one ACTIVE version: a partial unique index on PostgreSQL, supplied through the Flyway placeholder `one_active_policy_index` (a plain index on H2, which has no partial indexes; `PolicyService` enforces it on both). Seed: version 1 = `policies/default-policy.yaml`, ACTIVE |

- **Reserved:** V19 is reserved for the ML risk model (moved from V14 in M1.1, from V15 in P1, from V16 in L1, from V17 when the review preview took it, then from V18 when policy operator identity took it). V20–V22 are reserved for the resource-impact design (`docs/resource-impact-design.md`, M3.4 Stage 0; planned as V10–V12, then V11–V13, then V12–V14, then V15–V17, then V16–V18, then V17–V19, then V18–V20, and moved each time a later phase took a number). They are design only, and no migration file exists for them yet.

- `spring.jpa.hibernate.ddl-auto=validate` everywhere, **including tests**: the H2 test database is built by the same migrations, so any drift between entities and SQL fails the build.
- Scripts use portable SQL that runs on both PostgreSQL and H2. Where the two differ, a Flyway placeholder
  carries the difference: `json_type` (V13, `jsonb` / `JSON`) and `one_active_policy_index` (V15). Both are set in
  `application.properties` and overridden in `application-test.properties`; a standalone `Flyway.configure()` in
  a test must pass both.
- Enum columns have CHECK constraints. **Adding an enum value requires a new migration** that drops and re-creates the constraint (see V3).
- **Upgrading a database created before Flyway** (by the old `ddl-auto=update`): start once with `SPRING_FLYWAY_BASELINE_ON_MIGRATE=true`. Flyway records the existing schema as V1 and applies V2+. Existing agents have no API key after the upgrade — issue one with `POST /api/v1/agents/{id}/rotate-key`. Without the flag, startup fails with a clear message and changes nothing.

---

## Security Assumptions

- **Least privilege / deny by default** — an agent can do nothing until explicitly granted an action on a tool.
- **Separation of identity and authorization** — `Agent`/`Tool` describe *who/what*; `AgentToolPermission` describes *what is allowed*; `PermissionEngine` decides.
- **Deterministic authorization** — same inputs and same database state always give the same result.
- **Authenticated identity** — the caller is identified by its API key, not by the request body; the body's `agentId` must match the key's owner.
- **Credentials at rest** — only HMAC hashes of agent keys are stored; the pepper and admin key live only in the environment.
- **Transport security is assumed** — API keys are bearer credentials, so AgentShield must be served over TLS (terminated by a reverse proxy or ingress) outside local development.
- **Operator identity** — people sign in with their own accounts and roles (L1); the shared admin key remains as a break-glass credential with full access, recorded as `admin-key` in the admin log.
- Error responses never echo database internals or credentials; reasons contain only registered names.

## Current Limitations

- Failed authentications (401) are logged but not written to `audit_logs`, and there is no rate limiting or lockout (key entropy makes guessing infeasible, but floods are not throttled).
- The break-glass admin key is shared: actions taken with it are attributed to `admin-key`, not a person. Operator passwords cannot yet be changed or reset from the console (an admin can disable the account and create a new one). No MFA or SSO.
- The login throttle is per email, in memory and per instance; it is not IP-based and does not survive a restart.
- One active key per agent; rotation has no overlap/grace period, so the agent must switch to the new key immediately.
- Changing the pepper invalidates all agent keys.
- `/actuator/health` is public and shows component details (`show-details=always`).
- Permissions cannot be edited in place; revoke (DELETE) and re-grant to change them.
- Permissions are per (agent, tool, action) — no resource-path scoping yet (e.g. "READ only under `src/`").
- Policy rules are data (P1), but they match only on action, tool and resource string (not agent, session,
  arguments or time). The guard-rail invariants are checked on fixed sample requests, not proven for every
  resource. An activation changes only the backend instance that handled it until the others restart. The
  admin log records that a draft was created or edited and its sha256, not what changed. The optional four-eyes rule
  compares accounts, not people.
  See [`docs/policies.md`](policies.md#limitations).
- The Risk Engine's own scoring is deterministic/rule-based (Phase 1); it is not a trained
  model, and it has no knowledge of agent history, request frequency, or session/trajectory
  context — each request is scored independently. See `docs/risk-engine.md`.
- No retries or caching around the Risk Engine call; a failure always takes the fallback path
  rather than retrying (a retry could exceed the timeout budget).
- Risk Engine integration runs synchronously in the request path; no async processing or queue.
- Trajectory analysis is cooperative and deterministic. It sees only requests that reach the gateway,
  uses the last 10 audit rows per session, trusts the client-supplied `sessionId` within an
  authenticated agent, and is not ML. It can escalate ALLOW to REVIEW and cannot block by itself. See
  [Trajectory Analysis](#trajectory-analysis).
- The live alert feed (M4.2, frontend) polls `GET /api/v1/audit` every 10 seconds. It is pull-based,
  not push-based, so alerts can be up to one poll interval late.
- Content inspection (V13) stores personal data found in the **resource** as-is: on the audit row and on the
  review row, because review claim and decision-token redeem compare the exact resource string (redacting it
  would break them). Only a secret in the resource is redacted, on the audit row (`[REDACTED:<TYPE>]`); that
  request is denied, so no review row or token exists for it. Inspection is pattern-based (regex, checksums,
  entropy), so it can miss encoded or split values and can flag ordinary text that matches an injection phrase.
  JSON escapes are decoded up to five levels deep; other encodings are not. Source code can still match: for example a
  string literal that continues with a complete phrase (`"\nYou are now connected"` is REVIEW), a real-looking test
  password, or a lone `"\u202e"` constant. In tool output only
  the sentence or line holding a detected phrase is redacted, not instructions in the next one.
  Audit rows written before V13, and V13 rows without arguments written before V13.1, have NULL inspection
  columns and show "Not recorded".
- Alerts to Telegram and email ([`docs/alerts.md`](alerts.md)) are best effort and kept in memory: they can be late,
  lost in a crash, or sent twice. Agents are not notified of a review decision; they poll
  `GET /api/v1/gateway/reviews/{id}`.
- The human review workflow has no authenticated reviewer identity or RBAC: `reviewer` is a name the operator types while using the
  single shared admin key. Decisions and claims are stored on the review row but are not written to an
  admin audit trail. The TTL is one global setting. An approval lets the agent run the approved operation
  once; AgentShield does not see or verify the tool call itself. See [Human Review Workflow](#human-review-workflow).

## Future Roadmap

0. Resource inventory, resource relationships and resource-impact (blast-radius) analysis, behind
   a default-OFF flag. **Design only** — see `docs/resource-impact-design.md`. Nothing in that
   design is implemented.
1. Audit authentication failures and admin actions; rate limiting on authentication failures.
2. Per-operator admin identities with RBAC (e.g. OIDC for humans), replacing the shared admin key.
3. Key expiry and overlapping rotation (two valid keys during a grace period); optional mTLS for agents.
4. Resource-scoped permissions (path / pattern constraints per grant).
5. ML-based anomaly detection. Deterministic trajectory / session analysis is implemented as a
   separate gateway stage (see [Trajectory Analysis](#trajectory-analysis)). Any ML model, and
   calibration of the trajectory thresholds against labelled data, remain future work.
6. Review queue UI and the frontend dashboard, built on the Phase 3 `review_requests` data
   (persistent human review workflow — PENDING/IN_REVIEW/APPROVED/REJECTED — is implemented;
   see [Human Review Workflow](#human-review-workflow)); notifications and reviewer RBAC.

---

## Port Assignments

| Service | Port |
|---------|------|
| Backend (Spring Boot) | 8081 |
| Risk Engine (FastAPI) | 8000 |
| Frontend (Next.js) | 3000 |
| PostgreSQL | 5434 (host) → 5432 (container) |

---

## Deployment (local, Docker Compose)

`docker compose up --build` runs PostgreSQL, the risk engine, the backend and the console on one machine (steps in the
README, "Docker Quick Start"). There is no production deployment.

- Each service has a health check; the backend starts after PostgreSQL and the risk engine are healthy, the console
  after the backend. The three application images run as non-root (uid 10001).
- All published ports are bound to `127.0.0.1`. Secrets come from `.env`; Compose refuses to start without them.
- The console image fixes `BACKEND_URL` at build time, because Next.js resolves rewrites during `next build`.
- The Next.js proxy calls the backend as `http://backend:8081`, a non-loopback host over plain HTTP, so the Compose
  file sets `AGENTSHIELD_SESSION_ALLOW_PLAIN_HTTP=true` for the backend. The application default stays `false`.

---

## Enforcement: decision tokens and the command guard (E1)

**What is enforced now.**

- Every `ALLOW` and every successful review claim returns a signed one-time decision token
  (HS256, `nimbus-jose-jwt`). It names the verified agent, the tool, the action, a SHA-256 of the resource,
  its source (`ALLOW` or `REVIEW_APPROVED`) and a short expiry (default 60 s). `DENY` and `REVIEW` never
  carry a token.
- `POST /api/v1/gateway/decisions/redeem` checks, in order: signature and expiry (401), that the token was
  issued to the calling agent (403), that the agent is still `ACTIVE` (403, so suspending an agent stops
  pending redemptions), that the tool, action and resource match (403), and then inserts the `jti` into
  `decision_redemptions` (409 if it is already there). The insert is the one-time guarantee: concurrent
  redeems have exactly one winner.
- `agentshield-guard` (`guard/`) wraps a real command. It evaluates, waits for review if asked, redeems, and
  only then runs the command with `subprocess.run(argv, shell=False)`. Any gateway or redeem error exits 5
  without running anything (fail closed). The simulator's mock executor follows the same redeem-first rule.
- Tokens and API keys are never logged by the backend, the SDK, the simulator or the guard.

**What is still cooperative.**

- The guard protects only commands run through it. An agent, script or person that runs `docker`,
  `kubectl` or `git` directly is not stopped. The target systems (Docker, Kubernetes, registries) do not
  check AgentShield tokens; doing that would need a plugin or admission controller in each target.
- The resource string is what the caller declares. The guard does not parse the command to prove that it
  touches only the declared resource.
- The token is a bearer value within its short lifetime, bound to the agent's key by the `sub` check.

### Guarded Jenkins pipeline (E2)

The root `Jenkinsfile` runs on a local Jenkins and wraps every side-effecting command in `agentshield-guard`.
Setup, expected results and troubleshooting are in `ci/jenkins/README.md`.

```
 Jenkins build #n  (session = BUILD_TAG = jenkins-agentshield-guarded-deploy-n, agent jenkins-ci-agent)
 │
 ├─ Setup ─────────── venv: pip install -e sdk/python -e guard   (unguarded: local checks only)
 │
 ├─ Build and test ── guard ─► POST /gateway/evaluate  docker WRITE image:agentshield-risk-engine:n
 │                             ◄─ ALLOW + decisionToken
 │                    guard ─► POST /gateway/decisions/redeem   ◄─ 200 (jti recorded once)
 │                    guard ─► docker build --target test       (pytest; failure fails the build)
 │                    guard ─► … same for the final image localhost:5001/agentshield-risk-engine:n
 │
 ├─ Attack (ATTACK) ─ guard ─► filesystem READ $WORKSPACE/.env  ◄─ DENY (policy: secret resource)
 │                    exit 3, cat never runs ─► "Blocked by AgentShield", build fails
 │
 ├─ Push ──────────── guard ─► docker EXTERNAL_REQUEST registry:localhost:5001/…  ◄─ REVIEW
 │                    guard polls GET /gateway/reviews/{id} every 3 s  ◄── operator approves in console
 │                    guard ─► POST /gateway/reviews/{id}/claim  ◄─ decisionToken (REVIEW_APPROVED)
 │                    guard ─► redeem ─► docker push localhost:5001/agentshield-risk-engine:n
 │
 ├─ Deploy staging ── guard ─► docker WRITE deploy/staging/risk-engine ─► ALLOW ─► redeem
 │                    ─► ci/jenkins/deploy-staging.sh (pull from registry, replace container, :8100)
 │
 └─ Smoke test ────── guard ─► http READ http://localhost:8100/health ─► ALLOW ─► redeem ─► curl
```

Guard exit codes map to stage failures: 3 becomes "Blocked by AgentShield (denied or rejected)", and 4 or 5
becomes "AgentShield could not authorize (fail closed)". The console's CI/CD page groups sessions matching
`^jenkins-.+-\d+$` or `^guard-[0-9a-f]{12}$` as **Real pipeline runs**. Their steps are the recorded requests in
order, with no catalog. A run whose recorded steps were all allowed is labelled **Authorized**, not Succeeded:
AgentShield sees decisions, not command results.

### MCP proxy (M1)

`agentshield-mcp-proxy` (`mcp-proxy/`) applies the same contract to an AI agent's MCP tool calls. It is a stdio MCP
server that launches one downstream MCP server (the official filesystem server in the shipped config). For each
`tools/call` it:

1. canonicalizes the resource paths and rejects anything outside the allowed root;
2. evaluates with the exact arguments the server will receive;
3. waits for and claims a review if needed;
4. redeems the token;
5. calls the server;
6. sends the text output to `POST /api/v1/gateway/inspect`, withholding it on DENY and redacting it on REVIEW.

Gateway errors fail closed. Sessions are `mcp-<12 hex>`, one per proxy process, and the console labels them "MCP
proxy". No backend change was needed. Details, the demo script and limitations are in `docs/mcp-proxy.md`.

