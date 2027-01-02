# AgentShield: instructions for Claude Code

AgentShield is a runtime security gateway. Before a pipeline step or an AI agent uses a tool, the gateway answers
**ALLOW**, **REVIEW** (a person must approve) or **DENY**, explains why and records it.

**Purpose, in this order:**

1. Protect software pipelines (CI/CD) while they run: build, push, deploy and the commands in between.
2. Protect AI agents and their tool calls.

It is also an MCA major project, so decisions must be explainable and claims must be backed by evidence.

**When sources disagree:** the code wins, then `docs/architecture.md`, then `README.md` ("Project Status").
Design documents describe plans, not existing features.

## Folders

| Folder | What it is |
|--------|------------|
| `backend/` | The gateway: Java 17, Spring Boot 3, Maven, PostgreSQL, Flyway. Package `com.agentshield` |
| `frontend/` | Operator console and public `/welcome` page: Next.js 16 App Router, React 19, TypeScript, Tailwind 4 |
| `risk-engine/` | Python FastAPI service, `POST /score`. Fixed rules and weights |
| `guard/` | `agentshield-guard`: runs a real command only after its decision is redeemed. Used by the `Jenkinsfile` |
| `mcp-proxy/` | Puts one MCP server (filesystem or GitHub) behind AgentShield |
| `sdk/python/` | Python client used by the guard, the MCP proxy and the simulator |
| `simulator/` | CI/CD agent simulator. Mock tools only |
| `ci/jenkins/`, `Jenkinsfile` | Local Jenkins pipeline protected by the guard |
| `demo-workspace/` | Files for the MCP demo. Every value is fake, including its committed `.env` |
| `scripts/` | Creates `.env`, sets up agents and alerts, runs demos |
| `docs/` | Documentation. Start at `docs/README.md` |

## How a decision is made

Order in `backend/src/main/java/com/agentshield/gateway/GatewayService.java`:

1. **Authentication** (Spring Security): the agent's own API key, otherwise HTTP 401.
2. **PermissionEngine**: agent identity and status, tool status, explicit grant. Any failure is a final DENY.
3. **ContentInspector**: patterns for secrets, personal data and prompt injection. A secret is a DENY; other findings
   raise ALLOW to REVIEW.
4. **PolicyEngine**: the active versioned YAML policy. First match wins, and no match is a DENY.
5. **Risk Engine**: only for ALLOW or REVIEW. It can only escalate. If it fails, the risk is treated as HIGH.
6. **TrajectoryService**: the last 10 requests of the session. It can only raise ALLOW to REVIEW.
7. **Audit**, plus a review request when the result is REVIEW.

An ALLOW or a claimed approval carries a signed one-time token. The guard and the MCP proxy redeem it before they act.

Keep these properties:

- No stage after PermissionEngine can grant access. Later stages only make a decision stricter.
- Failures never loosen a decision. The guard and proxy fail closed, a Risk Engine failure escalates, and a
  trajectory failure is logged and leaves the decision as it was.
- Nothing here is machine learning. Do not call it ML or state accuracy figures.
- Enforcement is cooperative: a command run without the guard or the proxy is not stopped. Say so.
- Detection is pattern-based and can miss attacks. Never call a defence foolproof.

## Run

```bash
scripts/init-env.sh              # once: creates .env with random secrets, never overwrites one
docker compose up --build -d     # PostgreSQL 5434, risk engine 8000, backend 8081, console 3000 (127.0.0.1 only)
```

From source, for development:

```bash
docker compose up -d postgres risk-engine
set -a && source .env && set +a
cd backend && mvn spring-boot:run
cd frontend && npm ci && npm run dev     # second terminal, from the repository root
```

First admin account and sign-in: `docs/operator-login.md`.

## Test

Run the checks for every part you change, from the repository root.

```bash
# Backend: H2 in memory, no Docker or secrets needed
(cd backend && mvn test)

# Frontend
(cd frontend && npm ci && npm test && npm run typecheck && npm run lint && npm run build)

# Risk engine (use a virtual environment)
(cd risk-engine && pip install -r requirements.txt -r requirements-test.txt && pytest)

# SDK, guard and MCP proxy: separate runs, because each has its own "tests" package (Python 3.10+)
pip install -e sdk/python -e guard -e 'mcp-proxy[test]'
python -m pytest sdk/python
python -m pytest guard
python -m pytest mcp-proxy

# Simulator: standard library only
(cd simulator && python3 -m unittest discover -s tests -t .)
```

- A few backend tests need a real PostgreSQL and are skipped unless `AGENTSHIELD_PG_TEST_URL` is set. Use a throwaway
  database, never the one with your data.
- GitHub Actions covers the backend, risk engine, SDK, guard, MCP proxy and a Trivy scan. The frontend and the
  simulator have **no CI workflow**, so run their checks locally.

## Security rules

- Secrets live only in environment files that Git ignores (`.env`, `.env.alerts`, `~/.agentshield-mcp/`). Never put
  one in code, tests, docs, logs or a commit. Do not open or print those files.
- Add new settings to `.env.example` with an empty or safe value.
- Never weaken or switch off a security control to make a test pass. Fix the cause.
- Agent API keys are stored only as HMAC-SHA256 hashes with a server-side pepper. Operator passwords use BCrypt.
- Console sessions are server-side with CSRF protection. Roles (VIEWER, REVIEWER, ADMIN) are enforced in
  `SecurityConfig`, not only hidden in the UI. The admin API key is a break-glass credential.
- Do not redesign authentication unless the task asks for it.
- Validate input on the server. Show and store redacted findings, never the raw secret or personal data.
- Do not publish the Compose ports on another interface without HTTPS.

## Data and migrations

- **Ask before deleting data.** That includes `docker compose down -v`, removing volumes, dropping tables and
  destructive migrations.
- Migrations are in `backend/src/main/resources/db/migration`, currently V1 to V18. A new one takes the next free
  number. No future number is reserved.
- Never edit an applied migration. Add a new one that works on both PostgreSQL and H2.
- Hibernate runs with `ddl-auto=validate`, so entities and SQL must match. A new enum value needs its CHECK constraint
  updated.

## Git rules

- Check `git status` first. Work on a branch, not on `main`. Changes reach `main` through a pull request.
- Commit or push only when asked. Keep commits small and describe the actual change.
- Never force push, rewrite history, or delete branches without explicit confirmation.
- Never commit secrets, build output or AI tool folders such as `.claude/`.

## Working rules

- Read the existing code first, and reuse it. Do not rewrite working code or add a dependency without a reason.
- Keep business logic out of controllers. APIs live under `/api/v1/`.
- **Never claim a result you did not get.** Say "tests pass" only after running them, with the counts. If something was
  skipped or failed, say so and show why.
- Do not invent research, benchmarks, statistics or API responses.
- Find the root cause of a failure before changing code.
- A change is done when it is tested, checked for security and documented.
- Ask when an unclear requirement could cause significant rework. Otherwise proceed.
- UI: WCAG 2.2 AA, keyboard access, light and dark themes, reduced motion, and small screens. Never show a security
  state by colour alone.
- For frontend work, read `frontend/AGENTS.md` first: this Next.js version differs from older ones.

## Not implemented

Do not describe these as existing: ML scoring, resource-impact analysis, general or IP-based rate limiting (only a
per-email login throttle exists), MFA, SSO, password reset, multi-tenancy, billing, grants scoped to a resource path,
scanning of a model's own replies, production deployment.

## Documentation

| Topic | Document |
|-------|----------|
| Index and reading order | `docs/README.md` |
| Architecture and migrations | `docs/architecture.md` |
| REST API | `docs/api-design.md` |
| Policies | `docs/policies.md` |
| Sign-in and roles | `docs/operator-login.md` |
| Alerts | `docs/alerts.md` |
| MCP proxy | `docs/mcp-proxy.md` |
| Jenkins pipeline and guard | `ci/jenkins/README.md`, `guard/README.md` |
| Threat model | `docs/threat-model.md` |
| Console design | `DESIGN.md`, `docs/frontend-design-system.md` |

Update the matching document when behaviour changes, and never document a feature that does not exist.
