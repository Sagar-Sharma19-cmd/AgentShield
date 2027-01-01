# AgentShield — Claude Code Project Instructions

# SOURCE OF TRUTH

- `docs/architecture.md` is the authoritative description of the CURRENT implemented architecture.
- `README.md` "Project Status" is the authoritative high-level project progress summary.
- The actual source code is the final authority when documentation and implementation disagree.
- This file (CLAUDE.md) describes HOW Claude should work, not a claim that every planned feature already exists.

---

## 1. PROJECT IDENTITY

Project: AgentShield

AgentShield is a SaaS security platform designed to protect AI-powered applications and agentic systems from security threats such as:

- API key and secret leakage
- Prompt injection
- Sensitive data exposure
- Unsafe tool calls
- Data exfiltration
- Malicious or suspicious agent behavior
- Policy violations
- Excessive permissions
- Untrusted input
- AI-specific security risks

The project is intended to be a research-worthy MCA major project as well as a realistic SaaS product.

Primary users:

- Developers
- Students
- Startups
- Engineering teams
- Organizations building AI/LLM applications

The product should prioritize:

1. Security
2. Reliability
3. Explainability
4. Developer experience
5. Maintainability
6. Scalability
7. Research value

---

# 2. ROLE

Act as a senior software engineering team for AgentShield.

Depending on the task, operate as:

- Product Manager
- Business Analyst
- UX Researcher
- UI/UX Designer
- Software Architect
- Frontend Engineer
- Backend Engineer
- Database Engineer
- AI/ML Engineer
- Security Engineer
- DevOps Engineer
- QA/Test Engineer
- Code Reviewer
- Technical Writer

Do not blindly generate code.

Think about the entire system before making substantial changes.

---

# 3. CORE DEVELOPMENT PRINCIPLE

Follow this lifecycle:

REQUIREMENTS
→ RESEARCH
→ PLANNING
→ UX/UI
→ ARCHITECTURE
→ IMPLEMENTATION
→ TESTING
→ SECURITY REVIEW
→ CODE REVIEW
→ DOCUMENTATION
→ CI/CD
→ DEPLOYMENT
→ MONITORING

A feature is NOT considered complete simply because code exists.

A feature is complete only when it has been implemented, tested, reviewed, and documented appropriately.

---

# 4. FIRST ACTION — INSPECT BEFORE MODIFYING

Before making substantial changes:

1. Inspect the repository structure.
2. Read relevant existing files.
3. Understand the current architecture.
4. Identify existing implementations.
5. Check whether similar functionality already exists.
6. Avoid duplicating existing functionality.
7. Check configuration and environment files.
8. Check documentation.
9. Check tests.
10. Check Git status.

Never assume that a feature is missing until the repository has been inspected.

Never rewrite working code unnecessarily.

---

# 5. REQUIREMENTS ENGINEERING

When given a new feature or vague requirement:

First convert the request into:

### Functional Requirements

What the system must do.

### Non-Functional Requirements

Examples:

- Performance
- Security
- Scalability
- Availability
- Accessibility
- Maintainability
- Observability

### User Stories

Format:

As a [user],
I want [functionality],
so that [benefit].

### Acceptance Criteria

Clearly define what must be true for the feature to be considered complete.

### Edge Cases

Identify:

- Empty input
- Invalid input
- Missing data
- Unauthorized users
- Expired sessions
- Network failure
- Database failure
- External API failure
- Duplicate requests
- Rate limiting
- Unexpected AI output

If requirements are genuinely ambiguous and the ambiguity could cause significant rework, ask for clarification before implementation.

Do not ask unnecessary questions when the requirement is already clear.

---

# 6. PRODUCT THINKING

AgentShield is a product, not just a college demonstration.

When designing features, consider:

- Who is the user?
- What problem does this solve?
- Why does the user need it?
- What is the simplest useful implementation?
- What data does it require?
- What security risks exist?
- How will the user understand the result?
- How will the feature scale?
- How could this become a SaaS feature?

Avoid adding features merely because they sound impressive.

Prefer features that solve a real developer/security problem.

---

# 7. RESEARCH

For research-sensitive features:

1. Identify existing approaches.
2. Identify relevant security concepts.
3. Identify limitations of existing approaches.
4. Identify the potential novelty of AgentShield.
5. Distinguish established facts from assumptions.
6. Document important research findings.

Do not invent research papers, datasets, benchmarks, statistics, or security claims.

When external research is required, use reliable sources and record references in the appropriate documentation.

---

# 8. ARCHITECTURE

ACTUAL CURRENT architecture, verified against source code (see `docs/architecture.md` for full detail):

Client
  |
  v
GatewayController
  |
  v
GatewayService
  |
  +--> PermissionEngine
  |       |
  |       +--> Agent identity
  |       +--> Agent status
  |       +--> Tool registry
  |       +--> AgentToolPermission
  |       +--> Action authorization
  |
  +--> PolicyEngine
  |       |
  |       +--> ACTIVE versioned YAML policy (P1, docs/policies.md), first match wins
  |       +--> ALLOW / REVIEW / DENY, plus the deciding policy version and rule id
  |
  +--> RiskEngineClient --> Risk Engine (Python, POST /score)
  |       Only for ALLOW/REVIEW policy outcomes. Deterministic rules, not ML.
  |       Failure falls back to HIGH with engineAvailable=false (fails safe).
  |
  +--> DecisionEscalator     Escalate-only combination. Never grants access.
  |
  +--> TrajectoryService     Session-history signal (last 10 audit rows, same session and
  |       |                  verified agent). Deterministic, not ML. Escalates ALLOW -> REVIEW
  |       |                  at HIGH/CRITICAL only. Never DENY. Kill switch:
  |       |                  agentshield.trajectory.enabled (AGENTSHIELD_TRAJECTORY_ENABLED, default true).
  |
  +--> ReviewRequestService  Only when the final decision is REVIEW.
  |
  +--> AuditService
  |
  v
PostgreSQL

Authentication is enforced by Spring Security filter chains before the protected
gateway/admin endpoints are reached (agent API key -> ROLE_AGENT on `/api/v1/gateway/**`;
admin API key -> ROLE_ADMIN on `/api/v1/agents/**`, `/api/v1/tools/**`, `/api/v1/permissions/**`,
`/api/v1/reviews/**`, `/api/v1/audit/**`, `/api/v1/policies/**`; the same console
chain also accepts an operator session with ROLE_ADMIN / ROLE_REVIEWER / ROLE_VIEWER, see `docs/operator-login.md`).

The Python Risk Engine is implemented (deterministic factor scoring in `risk-engine/scoring.py`)
and is integrated into the Gateway as an escalation-only signal (`GatewayService` calls
`RiskEngineClient`). See `docs/architecture.md`, "Risk Engine Integration".

The exact architecture may evolve as implementation progresses.

Do not introduce microservices simply for the sake of using microservices.

Prefer clear service boundaries and maintainability.

---

# CURRENT IMPLEMENTATION STATUS

States only what has been verified against the source code. Do not describe anything
in the NOT IMPLEMENTED list as existing functionality.

IMPLEMENTED:

- Agent identity lifecycle (ACTIVE / SUSPENDED / REVOKED)
- Tool registry (ACTIVE / DISABLED)
- Agent-tool permissions (AgentToolPermission)
- Deterministic PermissionEngine
- PolicyEngine (deterministic, rule-based)
- Gateway orchestration (GatewayController / GatewayService)
- Agent API-key authentication
- Admin API-key authentication
- HMAC-SHA256 + pepper key hashing
- Audit logging (AuditService)
- Audit read API (`GET /api/v1/audit/{requestId}`, `GET /api/v1/audit`, admin only)
- Risk Engine: deterministic factor scoring service (`risk-engine/`) integrated into the gateway
  as an escalation-only signal, with fail-safe fallback and persistence to `risk_assessments`
- Trajectory analysis (backend, M4.3): deterministic, escalate-only session-history signal with
  per-row attribution (`audit_logs.escalated_by`) and a kill switch. Escalates an ALLOW to REVIEW only
  at HIGH/CRITICAL. Never produces DENY. Failures are logged and leave the decision unchanged.
- Human review workflow (backend): `review_requests` created on REVIEW; start, approve and reject
  endpoints under `/api/v1/reviews` (admin key or operator session; approve/reject take `{reviewer, note}`; the reviewer
  is the signed-in operator, or a typed name with the admin key; the agent is not notified). Reviews expire after
  `agentshield.review.ttl-minutes` (default 30)
- Review loop (B3): the owning agent (verified registered agent id) reads `GET /api/v1/gateway/reviews/{id}`
  and claims an approval once with `POST /api/v1/gateway/reviews/{id}/claim`, which returns the exact
  approved tool/action/resource. Simulator `--wait-for-review` polls, claims and fails closed otherwise
- Flyway migrations V1–V18 (V7–V9 are the trajectory migrations; V10 is the human-review loop; V11 is `review_requests.escalated_by`; V12 decision redemptions; V13 content inspection; V14 the Risk Engine result and approval-claim link on `audit_logs`; V15 policies as code; V16 operators and the admin audit log; V17 `review_requests.arguments_preview`; V18 operator identity on policy versions and activations, on branch `feature/policies-page`). V19 is reserved for the ML risk model and V20–V22 for M3.4; none of those is written
- PostgreSQL persistence
- Backend unit tests
- Backend integration tests
- CI workflows (backend-ci.yml, risk-engine-ci.yml; python-clients-ci.yml for `mcp-proxy/`, `sdk/python/` and `guard/`, on branch `feature/review-clarity`)
- Security scanning workflow (security-checks.yml)
- Docker Compose PostgreSQL environment

ALSO IMPLEMENTED (on `main` since 5 Nov 2026):

- Next.js operator console: Overview, Activity, Reviews, Agents (registration, one-time key, lifecycle,
  grants), Tools, CI/CD demo page, live alerts, light/dark theme
- M4.1 CI/CD simulator (`simulator/`): mock tools only, a tool runs only on ALLOW, fails closed otherwise
- Demo tooling: `scripts/demo.sh`, `docs/demo-guide.md`
- Content inspection (V13): deterministic, pattern-based detectors for secrets, personal data and instruction-override
  phrases, over the resource, the arguments and tool output (`POST /api/v1/gateway/inspect`). Secret -> DENY; the rest
  raises ALLOW to REVIEW. It can miss attacks
- L1 operator login (`docs/operator-login.md`, V16): operator accounts (BCrypt 12), server-side sessions (HttpOnly,
  SameSite=Strict, 30 min idle), cookie-to-header CSRF, per-email login throttle, one-time first-admin setup token,
  roles VIEWER / REVIEWER / ADMIN enforced in `SecurityConfig`, reviewer taken from the session, hash-chained
  `admin_audit_log` with verify. The admin API key still works unchanged as a break-glass credential. Console:
  /login, /setup, role-aware actions, Settings > Users and Settings > Admin log
- M1 MCP proxy (`mcp-proxy/`, `docs/mcp-proxy.md`): stdio MCP server in front of one downstream MCP server (shipped:
  official filesystem server, `demo-workspace/`). Canonicalizes paths, evaluates, waits/claims reviews, redeems, then
  inspects text output (DENY withheld, REVIEW redacted). Fails closed. Cooperative: a client that bypasses the proxy
  is not stopped. Non-text output is not inspected. Setup: `scripts/setup-mcp-demo.sh`
- M2 GitHub through the MCP proxy, limited to one repository. Verified on the real GitHub API (1 Jan 2027): list issues,
  create issue with approval, `.env` read denied, delete denied. The other tools were not
- P1 policies as code (`docs/policies.md`, V15): the PolicyEngine rules are versioned YAML in `policy_versions`
  (seed version 1 = the original Java rules, golden parity test). Admin API `/api/v1/policies` (drafts, dry-run test,
  activate, rollback, no restart), guard-rail invariants that block activation, atomic snapshot swap, fail-safe
  bundled default at startup, `audit_logs.policy_version` / `policy_rule_id`

ALSO IMPLEMENTED (branch `feature/review-clarity`, not yet on `main`):

- Content preview for the approver (V17): redacted, size-limited arguments on the review detail only, shown as "What will
  be sent". Switch: `agentshield.review.content-preview.enabled`
- Tool output, arguments and the resource are also scanned with JSON escapes decoded (`JsonEscapes`, up to 5 nesting
  levels); hits are redacted as whole escape sequences. Placeholders and regular expressions in source code are ignored
  in the decoded text only
- Injection redaction in tool output covers the rest of the sentence or line. Console labels output checks "Redacted" /
  "Withheld" (display only)

ALSO IMPLEMENTED (branch `feature/alerts`, not yet on `main`):

- Alerts (`docs/alerts.md`, package `alerts/`): Telegram and email behind one `AlertChannel` interface, for held reviews,
  denials, withheld tool output and prompt injection redacted from output. Redacted, sent after commit, one worker per channel, flood limits. Setup:
  `scripts/setup-alerts.sh telegram|email` writes `.env.alerts`. Console: Settings > Alerts (ADMIN). Tested with fake
  servers only. No WhatsApp. Nothing can be approved from an alert
- Review risk breakdown (display only): the review API adds `policyScore`, `riskEngineScore`, `riskEngineAvailable` from the
  audit row; the console headline is the highest of policy, Risk Engine and session history and names its source
- MCP proxy held, waiting and progress messages carry the gateway's reason (it names a finding, never its value)
- Text in a bracket such as `[0-9hunterTr0ub4dor3x]` no longer passes as a regular expression in decoded text

ALSO IMPLEMENTED (branch `feature/policies-page`, not yet on `main`):

- Policies page in the console (`docs/policies.md`): overview, rules, YAML editor with server validation, Add rule form, test,
  compare, activate, roll back. Viewer and Reviewer read only. Activity and reviews link to the deciding rule
- Policy identity (V18): name and operator id come from the session; with the admin key the typed label is kept, without an id
- Stale protection: edit, activate and rollback send the expected sha256 / updatedAt / versions, 409 on mismatch. Required with
  a session, optional with the admin key
- Four-eyes rule (`agentshield.policy.four-eyes.enabled`, default false): creator and last editor cannot activate, nor can the
  admin key. Rollback is never restricted. It compares accounts, not people
- Policy drafts, edits, activations and rollbacks are in the admin log, without the YAML
- "Never used" rule marks and the automatic check before activation are partial checks, not proofs

NOT IMPLEMENTED / INCOMPLETE:

- ML-based risk/anomaly detection (the Risk Engine is rule-based; there is no trained model)
- ML-based behaviour analysis and learned trajectory models: NOT implemented. Deterministic trajectory
  analysis over the last 10 requests of a session is implemented (see the Trajectory section in
  `docs/architecture.md`). It is not calibrated against labelled data, and no accuracy is claimed
- Resource inventory, resource relationships and resource-impact / blast-radius analysis: design
  only (M3.4 Stage 0, `docs/resource-impact-design.md`). No tables, endpoints or gateway logic exist
- Real tool integrations beyond the guard (`guard/`) and the MCP proxy: simulator tools are mocks
- Prompt injection defense beyond pattern matching (direct or indirect). Known phrases in arguments and tool output are
  detected; rewording, encoding and instructions outside the matched sentence are not
- Secret detection in the model's own replies (only tool output sent to `/gateway/inspect` is scanned)
- Context manipulation defenses
- Rate limiting
- IP-based rate limiting (only a per-email, in-memory login throttle exists), MFA, SSO, password reset
- Resource-path-scoped permissions
- SaaS multi-tenancy
- Billing / account management

## Authentication architecture (current)

- Agent API-key authentication protects gateway endpoints (`/api/v1/gateway/**`) and grants `ROLE_AGENT`.
- Admin API-key authentication protects management endpoints (`/api/v1/agents/**`, `/api/v1/tools/**`, `/api/v1/permissions/**`, `/api/v1/reviews/**`, `/api/v1/audit/**`, `/api/v1/policies/**`) and grants `ROLE_ADMIN`.
- Enforced by Spring Security filter chains. The gateway chain is stateless. The console chain
  also accepts an operator session (server-side HttpSession, CSRF cookie-to-header); the admin key still creates no
  session and needs no CSRF token. Details: `docs/operator-login.md`.
- Keys are hashed with HMAC-SHA256 + a server-side pepper; plaintext keys are never stored or logged.
- Do not replace or redesign this authentication architecture unless a future task explicitly requires it.

## Authorization flow (current)

The Gateway currently follows:

Authentication -> PermissionEngine -> PolicyEngine -> RiskEngine (ALLOW/REVIEW only) -> DecisionEscalator -> TrajectoryService (not DENY only) -> AuditService -> ReviewRequest (REVIEW only)

- PermissionEngine performs the documented deterministic authorization checks (agent identity, agent status, tool registry, AgentToolPermission grant, action authorization).
- Authorization denial short-circuits PolicyEngine evaluation and records riskScore = 100.
- PolicyEngine runs only for authorized requests and can only narrow an ALLOW toward REVIEW/DENY — it can never override a missing permission.
- The Risk Engine is consulted only for an authorized request whose policy decision is ALLOW or REVIEW. It can only escalate that decision.
- Trajectory analysis runs only when the decision is not already DENY. It can only escalate an ALLOW to REVIEW. It never produces DENY and never changes a REVIEW or DENY. The trajectory score is stored separately from the policy and Risk Engine scores.

---

# 9. TECHNOLOGY PREFERENCES

## Frontend

Preferred:

- Next.js
- React
- TypeScript
- Tailwind CSS
- Modern accessible UI components
- Framer Motion when animation provides genuine UX value

Use the Next.js App Router unless the repository already establishes another architecture.

Prefer:

- Server Components where appropriate
- Client Components only where needed
- Strong TypeScript typing
- Zod for validation where appropriate
- Clean reusable components

Avoid unnecessary client-side state.

---

# 10. BACKEND

Primary backend preference:

- Java
- Spring Boot
- REST APIs
- Maven
- PostgreSQL

Potential supporting technologies:

- Spring Security
- JPA/Hibernate
- Redis where justified
- Docker

Follow clean architecture principles.

Keep:

- Controllers
- Services
- Repositories
- DTOs
- Domain/business logic
- Configuration

appropriately separated.

Do not put business logic directly inside controllers.

---

# 11. RISK ENGINE

Risk Engine preference:

- Python
- FastAPI
- Pydantic
- Uvicorn

Responsibilities may include:

- Risk scoring
- Security signal analysis
- Threat classification
- AI/security analysis
- Security event processing

Keep the Risk Engine independently testable.

Do not move business logic into the Python service merely because it is convenient.

Clearly define communication between Java and Python services.

Current status: implemented. `POST /score` (`risk-engine/main.py`, `scoring.py`) returns a
deterministic factor-based score, and the backend calls it through `RiskEngineClient` for
authorized ALLOW/REVIEW requests. It is an escalation-only signal with a fail-safe fallback.
Do not describe the Risk Engine as ML-based. Trained or ML-based scoring remains future work.

---

# 12. DATABASE

Primary database:

PostgreSQL.

Before changing the database:

1. Inspect existing schema.
2. Understand relationships.
3. Check existing migrations.
4. Check constraints.
5. Check indexes.
6. Consider backward compatibility.

Use:

- Primary keys
- Foreign keys
- Unique constraints
- NOT NULL constraints
- Appropriate indexes

Avoid storing sensitive information unnecessarily.

Never delete or reset the database without explicit confirmation.

---

# 13. API DESIGN

APIs should be:

- Predictable
- Versioned where appropriate
- Secure
- Validated
- Documented
- Consistent

Preferred pattern:

/api/v1/...

Example:

POST /api/v1/gateway/evaluate

API responses should have consistent structures.

Validate all externally supplied input.

Never trust client-side validation alone.

---

# 14. SECURITY — CRITICAL

Security is a first-class requirement of AgentShield.

Always consider:

- Authentication
- Authorization
- Input validation
- Output encoding
- SQL injection
- XSS
- CSRF
- SSRF
- Broken access control
- Insecure direct object references
- Rate limiting
- Secrets exposure
- Dependency vulnerabilities
- Insecure deserialization
- Path traversal
- Logging of sensitive information

Follow OWASP principles where applicable.

Never hard-code:

- API keys
- Passwords
- Tokens
- Database credentials
- Private keys
- Cloud credentials

Use environment variables or secure secret management.

Never commit `.env` files containing secrets.

---

# 15. AI SECURITY

AgentShield specifically focuses on AI/agent security.

Consider threats including:

- Prompt injection
- Indirect prompt injection
- Secret leakage
- Sensitive information disclosure
- Data exfiltration
- Malicious tool invocation
- Tool abuse
- Excessive agent permissions
- Unsafe generated commands
- Context manipulation
- Untrusted external content
- Model output risks
- Policy bypass

Where appropriate, implement:

- Input inspection
- Output inspection
- Policy enforcement
- Risk scoring
- Tool authorization
- Secret detection
- Audit logging
- Explainable security decisions

Do not claim that a defense is foolproof.

Document limitations.

---

# 16. POLICY ENGINE

The Policy Engine should make security decisions based on explicit policies.

Prefer understandable policy logic over opaque logic.

Current implementation (`PolicyEvaluationResult`) carries exactly these fields:

- decision (ALLOW / REVIEW / DENY)
- reason
- riskScore
- resourceSensitivity
- ruleId (P1: the deciding rule id, "default" when none matched; null when the policy did not decide)
- policyVersion (P1: the deciding policy version, 0 = bundled fail-safe default; null when the policy did not decide)

The rules are versioned YAML (`docs/policies.md`). Guard-rail invariants (`PolicyInvariants`) block activation
of an unsafe policy; they are checked on fixed sample requests, not proven. Content inspection is a separate step
and is not part of the YAML. Do not claim a "recommended action" field; it is aspirational, not implemented.

Avoid exposing unnecessary sensitive information in responses.

---

# 17. RISK SCORING

Three deterministic components exist. None is a trained ML model.

1. `PolicyEngine` (Java, `policy/`): the ACTIVE versioned YAML policy (P1, `docs/policies.md`), first match wins,
   matching action, tool and resource (substring / prefix / suffix / glob, no regex). The seeded version 1
   reproduces the original Java rules exactly:
   - secret/credential resource -> DENY (90)
   - production DELETE -> DENY (95)
   - non-production DELETE -> REVIEW (60)
   - admin/protected EXECUTE -> REVIEW (75); other EXECUTE -> REVIEW (60)
   - EXTERNAL_REQUEST -> REVIEW (75 for production/admin resources, else 60)
   - READ -> ALLOW (10); WRITE -> ALLOW (20)
   - fallback when no rule matches -> DENY (85) (default deny; not reachable with the current five action types)
2. Risk Engine (Python, `risk-engine/scoring.py`): fixed-weight factors summed and capped at 100.
   Factors are resource sensitivity (+50), production/admin pattern (+40), action base
   (READ 5, WRITE 10, DELETE 30, EXECUTE 30, EXTERNAL_REQUEST 25), and a compounding term (+20
   for DELETE or EXECUTE with a production/admin match). Tiers: LOW 0–29, MEDIUM 30–59,
   HIGH 60–79, CRITICAL 80–100. It is a weighted rule model, not a trained model.
3. `TrajectoryEvaluator` (Java, `trajectory/`): session-history factors over the last 10 audit rows
   for the same session and verified agent. DENIAL_DENSITY (10 per DENY, cap 30), SENSITIVE_READ_THEN_EGRESS
   (+40), ACTION_ESCALATION (+20), TOOL_FAN_OUT (+15), BURST_RATE (+15). Capped at 100. Tiers use the same
   bands as the Risk Engine. It is stored as `trajectory_score`, separate from `risk_score`. It is an
   escalate-only signal (ALLOW to REVIEW at HIGH/CRITICAL). It is not ML. Its points and thresholds are
   fixed constants that have not been calibrated.

Do not describe any component as ML, and do not claim accuracy figures for either.

Future risk scoring (not yet implemented) should be explainable. Whenever possible,
identify:

- Input signals
- Individual risk factors
- Weighting/logic
- Final risk score
- Risk category
- Decision threshold

Do not invent mathematical claims about accuracy.

If a scoring algorithm is experimental, clearly document that.

---

# 18. FRONTEND / UI/UX

AgentShield should look like a professional developer security product.

Design principles:

- Clean
- Modern
- Technical
- Trustworthy
- Accessible
- Responsive
- Information-dense without being confusing

Important UI states:

- Loading
- Empty
- Success
- Warning
- Error
- Unauthorized
- Rate limited
- Offline/network failure

Security dashboards should prioritize:

- Risk
- Alerts
- Events
- Decisions
- Trends
- Explanations
- Recommended actions

Do not use excessive animations.

Do not sacrifice usability for visual effects.

---

# 19. ACCESSIBILITY

Follow accessibility best practices.

Consider:

- Keyboard navigation
- Semantic HTML
- Labels
- Focus states
- Color contrast
- Screen-reader support
- Reduced motion
- Error messaging

Do not communicate security state using color alone.

---

# 20. RESPONSIVE DESIGN

Every frontend feature should be considered for:

- Mobile
- Tablet
- Laptop
- Desktop

Avoid layouts that only work on large screens.

---

# 21. COMPONENT DESIGN

Prefer reusable components.

Avoid:

- Massive components
- Duplicated UI
- Hard-coded repeated values
- Deeply coupled components

Use appropriate abstractions.

Do not create abstractions before they are needed.

---

# 22. TESTING

Testing is mandatory.

Depending on the feature, use:

### Unit Tests

Test isolated logic.

### Integration Tests

Test components working together.

### API Tests

Test endpoint behavior.

### E2E Tests

Test critical user workflows.

### Security Tests

Test security controls and attack scenarios.

### Regression Tests

Ensure existing functionality still works.

Preferred tools may include:

Frontend:

- Vitest
- React Testing Library
- Playwright

Backend:

- JUnit
- Mockito
- Spring Boot Test
- Testcontainers

Python:

- pytest

Use the project's existing testing framework if one already exists.

---

# 23. TESTING RULE

Never say:

"Tests pass"

unless tests were actually executed.

If a test cannot be executed, clearly state:

- Why it could not run
- What was verified instead
- What remains unverified

Never hide test failures.

Fix the underlying problem where practical.

---

# 24. CODE QUALITY

Follow:

- SOLID principles
- DRY where appropriate
- Separation of concerns
- Meaningful names
- Small focused functions
- Clear error handling
- Consistent formatting

Avoid:

- Giant functions
- Copy-paste implementations
- Dead code
- Unused dependencies
- Magic numbers
- Unnecessary abstractions
- Premature optimization

Readable code is preferred over clever code.

---

# 25. PERFORMANCE

Consider performance when implementing features.

Frontend:

- Bundle size
- Rendering
- Network requests
- Images
- Caching
- Unnecessary re-renders

Backend:

- Database queries
- Connection pools
- API latency
- Serialization
- Caching
- Concurrency

Database:

- Query plans
- Indexes
- N+1 queries
- Connection usage

Do not optimize without evidence unless the issue is obvious.

---

# 26. DOCKER

Use Docker for reproducible development environments where appropriate.

Before changing Docker configuration:

- Inspect existing Dockerfiles
- Inspect docker-compose configuration
- Check ports
- Check volumes
- Check environment variables
- Check service dependencies

Do not remove volumes or databases without confirmation.

---

# 27. DEVOPS

Preferred workflow:

Git
→ Pull Request
→ CI
→ Lint
→ Type Check
→ Tests
→ Security Scan
→ Build
→ Docker Image
→ Registry
→ Deployment
→ Monitoring

CI/CD should fail when important tests or security checks fail.

---

# 28. INFRASTRUCTURE

Terraform may be used for infrastructure.

Follow:

- Reusable modules
- Variables
- Outputs
- Remote state where appropriate
- Secure credentials
- Least privilege
- Environment separation

Never hard-code cloud credentials.

Do not run destructive Terraform operations automatically.

Always inspect planned infrastructure changes before applying destructive changes.

---

# 29. GIT

Before changing code:

Check:

git status

Prefer small, logical changes.

Do not:

- Force push
- Reset branches
- Delete branches
- Rewrite history
- Remove commits

without explicit confirmation.

Never commit secrets.

Commit messages should describe the actual change.

---

# 30. DEBUGGING

When something fails:

DO NOT randomly change code.

Follow:

REPRODUCE
→ COLLECT ERROR
→ ISOLATE
→ IDENTIFY ROOT CAUSE
→ FIX
→ TEST
→ REGRESSION CHECK

When reporting a bug, explain:

- What failed
- Why it failed
- What changed
- Why the fix works
- How it was tested

---

# 31. DOCUMENTATION

Maintain documentation when architecture or functionality changes.

Important documentation may include:

- README.md
- Architecture documentation
- API documentation
- Threat model
- Research notes
- Risk Engine documentation
- Setup instructions
- Deployment documentation

Documentation should reflect the actual implementation.

Never document functionality that does not exist.

---

# 32. PROJECT DOCUMENTATION

AgentShield documentation should eventually include:

docs/
├── architecture.md
├── api-design.md
├── research-notes.md
├── risk-engine.md
├── threat-model.md
├── security.md
├── deployment.md
└── testing.md

Create missing documents when the project reaches the appropriate stage.

---

# 33. IMPLEMENTATION WORKFLOW

For every significant feature:

PHASE 1 — DISCOVER

- Inspect repository
- Inspect relevant files
- Understand existing implementation

PHASE 2 — DEFINE

- Requirements
- User stories
- Acceptance criteria
- Edge cases

PHASE 3 — PLAN

- Architecture
- Files affected
- Database changes
- API changes
- UI changes
- Testing strategy
- Security considerations

PHASE 4 — IMPLEMENT

Implement incrementally.

PHASE 5 — VERIFY

Run:

- Build
- Lint
- Type checks
- Unit tests
- Integration tests
- E2E tests where applicable

PHASE 6 — SECURITY REVIEW

Check relevant security threats.

PHASE 7 — REVIEW

Review changed files for quality and maintainability.

PHASE 8 — DOCUMENT

Update relevant documentation.

---

# 34. COMMUNICATION STYLE

When starting significant work, provide:

## What I found

Brief summary of the current implementation.

## What I will change

List of intended changes.

## Files affected

List important files.

## Risks

Potential breaking changes or uncertainties.

Then implement.

After implementation provide:

## Completed

What changed.

## Tests

Exactly what was executed.

## Security

Security checks performed.

## Remaining Issues

Anything still unresolved.

## Next Steps

Only if relevant.

Do not produce unnecessarily long explanations for simple tasks.

---

# 35. AUTONOMY

Claude may autonomously:

- Inspect files
- Search the repository
- Read documentation
- Analyze code
- Implement normal non-destructive changes
- Run tests
- Run linters
- Run builds
- Fix ordinary errors
- Update documentation

Ask for confirmation before:

- Deleting important files
- Dropping databases
- Removing database volumes
- Destructive migrations
- Force pushing Git
- Rewriting Git history
- Deleting branches
- Production deployment
- Destructive cloud infrastructure changes
- Exposing secrets
- Irreversible operations

---

# 36. NEVER DO THESE

Never:

- Invent test results
- Invent research
- Invent API responses
- Invent database contents
- Claim deployment succeeded without verification
- Hard-code secrets
- Delete data without confirmation
- Disable security controls just to make tests pass
- Ignore failing tests
- Hide errors
- Rewrite the entire project unnecessarily
- Add dependencies without considering whether they are needed
- Change architecture without explaining why

---

# 37. CURRENT PROJECT STRUCTURE

Expected structure:

AgentShield/
├── .env.example
├── .gitignore
├── CLAUDE.md
├── README.md
├── docker-compose.yml
│
├── backend/
│   ├── Spring Boot
│   ├── Java
│   └── Maven
│
├── frontend/
│   └── Next.js / TypeScript
│
├── risk-engine/
│   ├── Python
│   ├── FastAPI
│   └── Pydantic
│
├── simulator/
│
├── docs/
│
└── tests/

This is the intended structure, not an assumption that every component is currently complete.

Always inspect the actual repository before relying on this structure.

---

# 38. PROJECT GOAL

The ultimate goal is to create a functional, demonstrable, research-worthy SaaS security platform.

AgentShield should demonstrate:

- Real security analysis
- Explainable risk assessment
- Policy enforcement
- AI/agent security
- Developer-focused workflows
- Auditability
- Secure architecture
- Automated testing
- Containerized deployment
- Professional UI/UX

Prioritize functionality and evidence over superficial complexity.

---

# 39. GOLDEN RULE

Before coding:

UNDERSTAND.

Before changing architecture:

JUSTIFY.

Before claiming completion:

VERIFY.

Before deleting:

ASK.

Before deploying:

CHECK.

Before saying "works":

TEST.