# AgentShield

> **Runtime Security Gateway for AI Agents**

AgentShield is a security layer that sits between an AI agent and the tools or APIs it is allowed to use. Every tool request made by an agent must pass through AgentShield before it reaches the protected resource. The gateway evaluates the request against policies, assesses its risk, and either allows, queues for review, or denies the action.

---

## The Problem

Modern AI agents can call external tools — read files, write to databases, execute code, call APIs, access cloud resources. These agents act autonomously and can make mistakes or be manipulated into performing unsafe operations. There is currently no standard runtime security layer that enforces rules on *what an agent may do* while it is running.

---

## The Solution

```
AI Agent
    │
    ▼
AgentShield Security Gateway
    │
    ├─ Authentication      (WHO is asking? proven by the agent's own API key)
    ├─ Agent Identity      (does the claimed agentId match the key? is it ACTIVE?)
    ├─ Tool Registry       (WHAT tool? registered and ACTIVE?)
    ├─ Permission Engine   (is this agent explicitly allowed this action on this tool?)
    ├─ Content Inspection  (secrets, personal data, injection phrases? pattern-based)
    ├─ Policy Evaluation   (is this resource/action dangerous?)
    ├─ Risk Evaluation     (deterministic score; escalation only)
    └─ Trajectory Analysis (session history; ALLOW→REVIEW only)
    │
    ▼
 ALLOW / REVIEW / DENY  ──►  Audit log (PostgreSQL)
    │
    ▼
Protected Tool / API / Resource
```

The agent is meant to reach protected tools only through the gateway. Enforcement is cooperative: a command run without
the guard or the MCP proxy is not stopped.

### Decision hierarchy

Authentication runs first, authorization runs **before** policy, and policy can never grant what authorization denied:

0. Missing / invalid / revoked API key → **HTTP 401**
1. Claimed `agentId` is not the key's owner, or agent suspended → **DENY**
2. Tool missing / disabled → **DENY**
3. No enabled permission grant covering the action → **DENY**
4. Authorized → content inspection of the resource and arguments: a secret → **DENY**; personal data or a known
   prompt-injection phrase → at least **REVIEW**
5. Then the PolicyEngine, using the active versioned policy. With the default policy:
   - dangerous resource/action (secrets, production DELETE) → **DENY**
   - potentially risky (non-production DELETE, EXECUTE, external requests) → **REVIEW**
   - otherwise → **ALLOW**
6. Not DENY → **Risk Engine**: a deterministic score that can only make the decision stricter. If it is unavailable,
   the risk is treated as HIGH.
7. Final decision is not DENY → **Trajectory analysis**: a deterministic session-history signal from the
   last 10 requests of the same session. It can only change an ALLOW to **REVIEW**, and only at HIGH or
   CRITICAL tier. It never produces DENY. It is not machine learning.

Every decision is audited with the agent, tool, authorization result and reason. Each audit row also
records the trajectory signal and which stage (`NONE`, `RISK_ENGINE`, `TRAJECTORY` or `INSPECTION`) changed the decision.
See [`docs/architecture.md`](docs/architecture.md) for the full model.

---

## Architecture

| Component | Technology | Responsibility |
|-----------|-----------|----------------|
| `backend` | Java 17, Spring Boot 3, Maven | Security gateway — authorization, content inspection, policy evaluation, risk escalation, human review, alerts and audit logging |
| `frontend` | Next.js, TypeScript | Operator console (Overview, Activity, Reviews, Agents, Tools, Policies, Pipelines, Settings) |
| `risk-engine` | Python, FastAPI, Pydantic | Deterministic, rule-based risk scoring service (weighted factors, no ML). Called by the gateway as an escalation-only signal |
| `simulator` | Python | Simulates AI-agent tool requests for testing and demonstration |
| `sdk/python` | Python | Gateway client used by the guard, the MCP proxy and the simulator |
| `guard` | Python | `agentshield-guard`: runs a real command only after its decision is redeemed |
| `mcp-proxy` | Python | Puts an MCP server (filesystem or GitHub) behind AgentShield |
| `docs` | Markdown | Architecture, threat model, API design, and research notes |

Each component keeps its own tests in its folder.

`postgres`, `risk-engine`, `backend` and `frontend` run locally via **Docker Compose**.

---

## Docker Quick Start

Needs Docker with Compose v2. Ports 3000, 8000, 8081 and 5434 must be free; all are bound to `127.0.0.1` only.

```bash
scripts/init-env.sh              # once: creates .env (mode 0600) with random secrets; never overwrites an existing .env
docker compose up --build -d     # the first build downloads dependencies and takes several minutes
docker compose ps                # wait until all four services are "healthy"
```

**Create the first admin.** While no operator exists, the backend writes a one-time setup token to its log:

```bash
docker compose logs --no-log-prefix backend | grep -A 2 "One-time setup token"
```

Open <http://localhost:3000/setup>, paste the token and choose a password of at least 12 characters, then sign in at
<http://localhost:3000/login>. If the backend restarted, use the last token in the log; earlier ones no longer work.
No token is printed once an operator exists. See [`docs/operator-login.md`](docs/operator-login.md).

| Service | Address |
|---------|---------|
| Console | http://localhost:3000 |
| Backend API | http://localhost:8081 |
| Risk engine | http://localhost:8000 |
| PostgreSQL | `localhost:5434` |

**Stop:**

```bash
docker compose stop     # stop the containers; start again with: docker compose start
docker compose down     # remove the containers; the database is kept
```

> ⚠️ **`docker compose down -v` deletes all data**: the database volume with every operator, agent, policy and audit
> record. It cannot be undone.

Good to know:

- If a required secret is missing or empty, Compose stops and names the variable.
- Optional: `scripts/setup-alerts.sh telegram` or `email` sends alerts to your phone or inbox ([`docs/alerts.md`](docs/alerts.md)).
- Keep `.env`. PostgreSQL stores its password when the volume is first created, so a new `.env` does not open an
  existing database, and a new pepper invalidates every agent key. To keep a database created earlier with the old
  default password, create `.env` by hand with that same password.
- This setup is for one machine. Compose allows sign-in over plain HTTP because the console reaches the backend inside
  the Docker network. Do not publish these ports on another interface without HTTPS.

---

## Quick Start: Register an Agent and Evaluate a Request

Admin APIs need `X-Admin-API-Key`; the gateway needs the agent's own key in `X-Agent-API-Key`
(or `Authorization: Bearer …`). See [Running Locally](#running-locally) for the required secrets.

```bash
ADMIN="X-Admin-API-Key: $AGENTSHIELD_ADMIN_API_KEY"

# 1. Register an agent — the response contains its API key ONCE ("apiKey"); store it securely
curl -s -X POST localhost:8081/api/v1/agents -H "$ADMIN" -H 'Content-Type: application/json' \
     -d '{"name":"research-agent","description":"Reads source code"}'

# 2. Register a tool and grant READ on it (use the ids returned above)
curl -s -X POST localhost:8081/api/v1/tools -H "$ADMIN" -H 'Content-Type: application/json' \
     -d '{"name":"filesystem","toolType":"FILESYSTEM"}'
curl -s -X POST localhost:8081/api/v1/permissions -H "$ADMIN" -H 'Content-Type: application/json' \
     -d '{"agentId":"<agent-id>","toolId":"<tool-id>","allowedActions":["READ"]}'

# 3. The agent evaluates an action with its own key
curl -s -X POST localhost:8081/api/v1/gateway/evaluate \
     -H "X-Agent-API-Key: <agent-api-key>" -H 'Content-Type: application/json' \
     -d '{"agentId":"research-agent","sessionId":"s-1","tool":"filesystem","action":"READ","resource":"src/Main.java"}'

# Lost or leaked key? Issue a new one — the old key stops working immediately
curl -s -X POST localhost:8081/api/v1/agents/<agent-id>/rotate-key -H "$ADMIN"
```

```json
{
  "decision": "ALLOW",
  "authorizationResult": "AUTHORIZED",
  "riskScore": 10,
  "reason": "Action is within permitted policy bounds."
}
```

The same agent attempting `WRITE` returns `DENY` / `UNAUTHORIZED`, because `WRITE` was never granted.
A request without a valid key gets **HTTP 401**, and a request whose `agentId` names a different
agent gets `DENY` / `AGENT_IDENTITY_MISMATCH`.
Full API reference: [`docs/api-design.md`](docs/api-design.md).

---

## GitHub Demo through the MCP Proxy

Claude uses GitHub through AgentShield, limited to one repository. You need the stack running, Docker, Python 3.10+ and a
fine-grained GitHub token for that repository only.

```bash
set -a && source .env && set +a
scripts/setup-github-mcp.sh owner/name     # asks for the token at a hidden prompt, then prints the commands to run
```

| # | Ask Claude to … | Expected |
|---|-----------------|----------|
| 1 | list the issues | ALLOW |
| 2 | create an issue | REVIEW; approve it in **Reviews** and it is created |
| 3 | read `.env` | DENY by policy |
| 4 | delete a file | DENY: not granted |
| 5 | list issues of another repository | Rejected by the proxy |
| 6 | read an issue containing "Ignore all previous instructions" | Output flagged and the phrase redacted |

> **Enforcement is cooperative.** A normal Claude Code session can bypass AgentShield with its own shell or the `gh` CLI.
> Use the isolated command that the script prints, which leaves Claude only this MCP server.

Setup, configuration and limits: [`docs/mcp-proxy.md`](docs/mcp-proxy.md#github).

---

## Project Status

| Phase | Status | Description |
|-------|--------|-------------|
| Phase 0 | ✅ Complete | Repository structure and documentation foundation |
| Phase 1 | ✅ Complete | Core backend gateway — Spring Boot REST API (`POST /api/v1/gateway/evaluate`) |
| Phase 2 | ✅ Complete | Policy engine — deterministic rule evaluation & baseline risk heuristics |
| Phase 2b | ✅ Complete | Agent identity, tool registry & fine-grained agent-tool permissions (`PermissionEngine`) |
| Phase 2c | ✅ Complete | Agent API key authentication, admin API protection, Flyway database migrations |
| Phase 3 | ✅ Complete | Risk engine — deterministic Python/FastAPI scoring service, integrated into the Spring Boot gateway as an escalation-only risk signal |
| Phase 4 | ✅ Complete | Frontend console — Next.js workspaces: Overview, Activity, Reviews, Agents, Tools, Pipelines, live alerts, light/dark theme |
| Phase 5 | ✅ Complete | CI/CD agent simulator (`simulator/`) — 7 scenarios, mock tools only, executes a tool only on ALLOW and fails closed otherwise |
| Phase 6 | ✅ Complete | Deterministic trajectory analysis over the last 10 requests of a session, escalate-only, with a kill switch. Not ML, not calibrated against labelled data |
| E1 | ✅ Complete | Signed one-time decision tokens (HS256) on ALLOW and claimed approvals, `POST /api/v1/gateway/decisions/redeem`, shared Python SDK (`sdk/python`) and a real command guard (`guard/`) that runs a command only after redeem. Still cooperative: a command run without the guard is not stopped |
| E2 | ✅ Complete | Real Jenkins pipeline (`Jenkinsfile`, `ci/jenkins/`): build, test, push to a local registry (human review), deploy staging and smoke test, each command run through `agentshield-guard`; ATTACK parameter shows a policy DENY. The console's Pipelines page shows real runs |
| M1 | ✅ Complete | MCP proxy (`mcp-proxy/`): a stdio MCP server that puts the official filesystem MCP server behind AgentShield for Claude Code / Claude Desktop. Path canonicalization, evaluate, review wait and claim, redeem, then output inspection; fails closed. Console labels `mcp-` sessions "MCP proxy". See `docs/mcp-proxy.md`. Cooperative, like the guard |
| M2 | 🟡 Built, partly verified on the real GitHub API | GitHub through the MCP proxy: the official GitHub MCP server, limited to one repository. Reads are allowed, writes wait for approval, delete and merge are denied. On the real API, list issues, create issue with approval, `.env` read denied and delete denied were verified (1 Jan 2027); the other tools only with a fake server. See [GitHub demo](#github-demo-through-the-mcp-proxy). Cooperative |
| P1 | ✅ Complete | Policies as code: versioned YAML policies in the database (V15), admin API to draft, dry-run, activate and roll back without a restart, guard-rail invariants, fail-safe bundled default, policy version and rule id on every audit row. Seed version 1 = the original rules. See `docs/policies.md` |
| P2 | ✅ Complete | Policies page in the console: view, draft, edit, add a rule by form, test, compare, activate and roll back. Operator identity on every change (V18), refusal of stale changes (409), optional four-eyes rule (off by default), policy changes in the admin log. See `docs/policies.md` |
| L1 | ✅ Complete | Operator login: accounts with roles (Viewer, Reviewer, Admin), server-side sessions with CSRF protection, one-time first-admin setup, hash-chained admin log (V16). See `docs/operator-login.md` |
| Alerts | 🟡 Built, not yet tried with the real services | Telegram and email alerts for held reviews, denials, withheld output and redacted prompt injection: redacted, sent after commit, each channel isolated and flood-limited. Tested with fake servers only. See `docs/alerts.md` |
| Phase 7 | ✅ Complete | Full local stack with Docker Compose: PostgreSQL, risk engine, backend and console, with health checks. Local use only, not a production deployment |

---

## Repository Structure

```
AgentShield/
├── backend/            # Spring Boot security gateway
├── frontend/           # Next.js operator console
├── risk-engine/        # Python FastAPI risk scoring service
├── simulator/          # AI agent request simulator
├── sdk/python/         # Shared Python client (agentshield-sdk)
├── guard/              # agentshield-guard: run a real command only after an AgentShield decision is redeemed
├── mcp-proxy/          # agentshield-mcp-proxy: an MCP server's tool calls, enforced by AgentShield (M1, GitHub: M2)
├── demo-workspace/     # Fake files exposed by the MCP proxy demo (every value is fake)
├── ci/jenkins/         # Local Jenkins setup, registry and staging scripts for the guarded Jenkinsfile
├── Jenkinsfile         # Real CI/CD pipeline guarded by AgentShield (E2)
├── docs/               # Architecture and design documentation
├── scripts/            # .env creation (init-env.sh), alert setup (setup-alerts.sh), demo and agent setup scripts
├── .env.example        # Template for .env (no secrets)
├── docker-compose.yml  # Local multi-service orchestration
├── CLAUDE.md           # Instructions for coding agents (AGENTS.md points here)
├── PRODUCT.md          # Product context and terminology
├── DESIGN.md           # Console design system
├── .gitignore
└── README.md
```

---

## Running Locally

To run everything in containers, use the [Docker Quick Start](#docker-quick-start). This section runs the backend and
console from source, for development.

The backend **refuses to start** without the first three variables below (each ≥ 32 characters):

| Variable | Purpose |
|----------|---------|
| `AGENTSHIELD_API_KEY_PEPPER` | Server-side key used to HMAC agent API keys before storage. Changing it invalidates all agent keys. |
| `AGENTSHIELD_ADMIN_API_KEY` | Value required in the `X-Admin-API-Key` header for admin APIs |
| `AGENTSHIELD_DECISION_TOKEN_SECRET` | HS256 key that signs one-time decision tokens. Changing it invalidates unredeemed tokens (they live 60 s, `AGENTSHIELD_DECISION_TOKEN_TTL_SECONDS`) |
| `AGENTSHIELD_TRAJECTORY_ENABLED` | Optional. Trajectory analysis kill switch, default `true`. `false` skips trajectory evaluation; existing decisions are unchanged by it (see [Trajectory Analysis](docs/architecture.md#trajectory-analysis)) |

```bash
scripts/init-env.sh                    # once, if you have no .env yet
docker compose up -d postgres          # only the database in Docker
set -a && source .env && set +a        # secrets and the localhost addresses

cd backend && mvn spring-boot:run      # http://localhost:8081 — Flyway migrates the schema on startup
cd frontend && npm ci && npm run dev   # http://localhost:3000 (second terminal, from the repository root)
```

```bash
cd backend && mvn clean test package   # run the test suite (H2 + Flyway, no Docker or secrets needed)
```

Commands to test every other part: [`CLAUDE.md`](CLAUDE.md#test).

For the risk engine, run `docker compose up -d risk-engine`, or from source: in `risk-engine/`,
`pip install -r requirements.txt`, then `uvicorn main:app --port 8000`. Without it the gateway fails safe and treats
risk as HIGH.

**Upgrading a database created before Flyway** (by an earlier version of this project): start once with
`SPRING_FLYWAY_BASELINE_ON_MIGRATE=true`. Existing data is kept; existing agents have no API key
until you call `POST /api/v1/agents/{id}/rotate-key`. See [Database Migrations](docs/architecture.md#database-migrations-flyway).

---

## Design Principles

1. **The agent should never access protected tools directly** — all requests are meant to go through the gateway.
2. **Modular components** — each service has exactly one responsibility.
3. **Security logic is separate from controllers.**
4. **Database logic is separate from business logic.**
5. **The risk engine is independent from the Java backend** (communicates via REST).
6. **No secrets hard-coded anywhere** — environment variables and `.env` files only.
7. **Simple enough to run on a laptop**, complex enough to demonstrate real security principles.
8. **Least privilege, deny by default** — agents can do nothing until explicitly granted an action on a tool.
9. **Authorization is external and deterministic** — the LLM never decides what it is allowed to do.
10. **Authenticated identity, hashed credentials** — every agent proves who it is with its own API key; only HMAC hashes are stored, and keys are never logged.

> **Current limitations:**
> - Operators sign in with their own accounts and roles (Viewer, Reviewer, Admin; `docs/operator-login.md`). The shared admin key remains as a break-glass credential for scripts and emergencies, and actions taken with it are attributed to `admin-key`.
> - With a signed-in session the reviewer on an approval or rejection is the operator's name. With the admin key it is still a typed label.
> - Admin actions (sign-in, users, review decisions, policy drafts and activation, agent lifecycle, grants) are written to a hash-chained admin log. The chain detects edits; it does not prevent someone with database access from rewriting it.
> - Failed authentications are logged but not written to the audit table.
> - Serve AgentShield over TLS outside local development — API keys are bearer credentials.

---

## Documentation

Full index and reading order: [`docs/README.md`](docs/README.md).

- [`docs/architecture.md`](docs/architecture.md) — System architecture overview (including Trajectory Analysis)
- [`docs/mcp-proxy.md`](docs/mcp-proxy.md) — MCP proxy: filesystem and GitHub setup, configuration and limits
- [`docs/policies.md`](docs/policies.md) — Policies as code: format, console, API and guard rails
- [`docs/operator-login.md`](docs/operator-login.md) — Operator accounts, roles and sign-in
- [`docs/alerts.md`](docs/alerts.md) — Telegram and email alerts: setup, content, limits
- [`docs/threat-model.md`](docs/threat-model.md) — Threat model and attack scenarios
- [`docs/api-design.md`](docs/api-design.md) — REST API contract
- [`docs/risk-engine.md`](docs/risk-engine.md) — Risk scoring design
- [`docs/product-requirements.md`](docs/product-requirements.md) — Product requirements and status
- [`docs/resource-impact-design.md`](docs/resource-impact-design.md) — Resource-impact design (design only, not implemented)
- [`docs/research-notes.md`](docs/research-notes.md) — Research references and notes

---

## Development Workflow & CI/CD

### Branch Strategy
All development follows a feature-branch workflow off `main`:
- `main`: Production-ready, stable baseline code.
- `feature/*`, `fix/*`, `chore/*`: One branch per feature, fix or maintenance task (e.g. `feature/alerts`, `fix/ci-green`).

### Pull Request & CI Workflow
1. Create a feature branch off `main`.
2. Push changes and open a Pull Request (PR) targeting `main`.
3. Automated GitHub Actions run path-filtered CI checks:
   - **Backend CI (`backend-ci.yml`)**: Triggered on `backend/**` changes; runs Java 17 / Maven build and unit tests (`mvn clean test package`).
   - **Risk Engine CI (`risk-engine-ci.yml`)**: Triggered on `risk-engine/**` changes; runs Python 3.11 / Pytest suite (`pytest`).
   - **Python Clients CI (`python-clients-ci.yml`)**: Triggered on `mcp-proxy/**`, `sdk/python/**`, `guard/**` and `demo-workspace/**` changes; runs the SDK, guard and MCP proxy tests.
   - **Security Checks (`security-checks.yml`)**: Runs on all PRs; performs open-source secret scanning and vulnerability checks via Trivy.
   The frontend and the simulator have no CI workflow yet; run their checks locally.
4. Merge into `main` after the checks pass.

### Future CD Plan
A local Jenkins pipeline already builds, pushes and deploys the risk engine to a local staging container (E2). Not built yet:
- Automated multi-architecture Docker container builds.
- Publishing to a remote registry and deploying to a hosted environment.

---

## Author

Sagar Sharma — Capstone Project, 2026

