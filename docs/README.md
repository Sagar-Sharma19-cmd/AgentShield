# Documentation

## Start here

1. [Project README](../README.md): what AgentShield does, how to start it, project status.
2. [architecture.md](architecture.md): how a request becomes ALLOW, REVIEW or DENY. Read the overview first, then use
   the rest as reference.
3. [operator-login.md](operator-login.md): create the first admin and sign in to the console.
4. [policies.md](policies.md): the rules behind the decisions and how to change them.
5. Protect something real: [a Jenkins pipeline](../ci/jenkins/README.md) first, then
   [an AI agent through the MCP proxy](mcp-proxy.md).
6. [threat-model.md](threat-model.md): what is covered, and what is not.

To give a demo, go to [demo-guide.md](demo-guide.md).

## Using AgentShield

| Document | What it covers |
|----------|----------------|
| [operator-login.md](operator-login.md) | Operator accounts, roles, sessions, first-admin setup and the admin log |
| [policies.md](policies.md) | Policy format, console page, API, guard rails and the optional four-eyes rule |
| [alerts.md](alerts.md) | Telegram and email alerts: setup, content and limits |
| [mcp-proxy.md](mcp-proxy.md) | The MCP proxy for the filesystem and GitHub servers: setup, configuration and limits |
| [demo-guide.md](demo-guide.md) | Step-by-step faculty demo. Parts are older than operator login and Docker Compose |

## Reference

| Document | What it covers |
|----------|----------------|
| [architecture.md](architecture.md) | The implemented architecture, decision flow and database migrations. Authoritative after the code |
| [api-design.md](api-design.md) | REST endpoints, requests, responses and errors |
| [risk-engine.md](risk-engine.md) | Scoring rules, weights and tiers of the Python risk engine |
| [threat-model.md](threat-model.md) | Assets, actors, attack scenarios and limits. Partial: some listed controls are only planned |
| [frontend-design-system.md](frontend-design-system.md) | Console design tokens, motion and page plans. See also [DESIGN.md](../DESIGN.md) |

## Plans and research (not descriptions of existing features)

| Document | What it covers |
|----------|----------------|
| [product-requirements.md](product-requirements.md) | Early requirements and plan. Its "current product" part is out of date |
| [resource-impact-design.md](resource-impact-design.md) | Design for resource-impact analysis. Nothing in it is implemented |
| [research-notes.md](research-notes.md) | Research context, open questions and design decisions |

## Component guides

| Document | What it covers |
|----------|----------------|
| [guard/README.md](../guard/README.md) | Running a command through `agentshield-guard` |
| [mcp-proxy/README.md](../mcp-proxy/README.md) | Short command list for the MCP proxy |
| [simulator/README.md](../simulator/README.md) | CI/CD agent simulator with mock tools |
| [ci/jenkins/README.md](../ci/jenkins/README.md) | Local Jenkins pipeline protected by the guard |
| [demo-workspace/README.md](../demo-workspace/README.md) | Fake files used by the MCP demo |
| [PRODUCT.md](../PRODUCT.md) | Users, positioning and terminology |
