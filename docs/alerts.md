# Alerts

AgentShield can message people when the gateway holds or denies a request, withholds tool output, or
redacts a possible prompt injection from it. There are two
channels, Telegram and email (Gmail or another SMTP server). Each is switched on or off by itself. Both are off until
they are set up.

Alerts are a convenience. The console and the audit log stay the record: an alert can be late or lost (see
[Limits](#limits)), and a missing alert never changes a decision.

## Set up

```bash
scripts/setup-alerts.sh telegram     # bot token from @BotFather (hidden prompt), then a one-time code
scripts/setup-alerts.sh email        # sender, recipient, app password (hidden prompt)
docker compose up -d backend         # restart the backend to use the new settings
```

The script sends a test message first and saves nothing if that fails. Settings go to `.env.alerts` (git-ignored, mode
0600). Setting up one channel keeps the other one's settings.

- **Telegram:** the script shows a random code. Send exactly that message to your bot within 5 minutes. The chat id is
  taken only from that message, so nobody else who writes to the bot can receive the alerts.
- **Gmail** needs 2-Step Verification and an [app password](https://myaccount.google.com/apppasswords), not the normal
  password.
- **Another mail server:** `SMTP_HOST=mail.example.com SMTP_PORT=587 scripts/setup-alerts.sh email`.
- **Backend started with Maven:** `set -a && source .env && source .env.alerts && set +a` before `mvn spring-boot:run`.
- **Switch a channel off:** set its `..._ENABLED=false` in `.env.alerts` and restart the backend.

**Settings > Alerts** in the console (Admin role) shows each channel's state, masked recipient, last delivery and last
error, with a separate test button for each. Credentials cannot be seen or changed there.

## What is sent

| Event | Title | Telegram | Email |
|---|---|---|---|
| Request held for review | `[AgentShield] REVIEW needed: <agent>` | at once | at once |
| Request denied | `[AgentShield] DENY: <agent>` | at once | grouped |
| Possible prompt injection redacted from tool output | `[AgentShield] REDACTED output: <agent>` | at once | grouped |
| Tool output withheld (a secret) | `[AgentShield] WITHHELD output: <agent>` | at once | grouped |

Output that was redacted only for personal data is not alerted. It is in Activity.

The body holds the agent, tool, action, resource, risk, reason and time. An alert for a held review starts with its
review id and expiry, also inside a group. The agent is the authenticated one, not the `agentId` the request claimed.
Arguments and tool output are never included.

An alert ends with "Open Reviews in the AgentShield console". It holds a link instead only when
`AGENTSHIELD_ALERTS_CONSOLE_URL` is a public `https://` address; `localhost`, private addresses and plain HTTP are
ignored. Nothing in an alert can approve or reject a request: that takes a signed-in person in the console.

Every text runs through all content detectors, also those switched off for decisions, and what they find becomes
`[REDACTED:<TYPE>]`. Line breaks, control characters and invisible characters are marked, for example `[U+202E]`, so
an agent can neither hide text, add a mail header nor forge a line of the message. Long values are cut. The subject never holds the resource.

## Delivery

An alert is published inside the gateway's transaction and handed over only after the commit, so a rolled-back decision
is never alerted. Each channel has its own thread and its own queue of 500 alerts. The gateway never waits for a
channel, and a slow or failing channel does not delay the other one.

| Limit | Telegram | Email |
|---|---|---|
| Messages sent one by one | 10 a minute | 12 held reviews an hour |
| Everything else | one message a minute | one email every 5 minutes |

- On Telegram, denials and redactions may use only half of the limit, so a flood of them cannot crowd out a held review.
- Alerts over the limit are not lost. They join the next group, which lists 20 (held reviews first) and counts the rest.
- A temporary failure is retried after 2 and after 5 seconds. A single alert that still fails joins the next group, and a
  group is sent up to three times. After that it is dropped, logged and counted in the console.
- When Telegram answers 429, nothing is sent to it until its `retry_after` has passed, however long that is. New alerts
  wait in the group.
- A refused password, a missing STARTTLS or a bad certificate is not retried.

Telegram is called only at `https://api.telegram.org`, and a redirect is an error, never followed. The bot token is part
of that address, so no address and no underlying error is ever logged or shown.

Email requires STARTTLS and checks the server's certificate and host name before the password is sent. There is no
setting to turn that off. Connecting and each reply may take at most 8 seconds.

## Settings

| Variable | Default |
|---|---|
| `AGENTSHIELD_ALERTS_TELEGRAM_ENABLED` | `false` |
| `AGENTSHIELD_ALERTS_TELEGRAM_BOT_TOKEN`, `_CHAT_ID` | none |
| `AGENTSHIELD_ALERTS_TELEGRAM_MAX_PER_MINUTE` | `10` |
| `AGENTSHIELD_ALERTS_EMAIL_ENABLED` | `false` |
| `AGENTSHIELD_ALERTS_EMAIL_SMTP_HOST`, `_SMTP_PORT` | `smtp.gmail.com`, `587` |
| `AGENTSHIELD_ALERTS_EMAIL_FROM` (also the SMTP user), `_TO`, `_PASSWORD` | none |
| `AGENTSHIELD_ALERTS_EMAIL_GROUP_MINUTES` | `5` |
| `AGENTSHIELD_ALERTS_EMAIL_MAX_PER_HOUR` | `12` |
| `AGENTSHIELD_ALERTS_CONSOLE_URL` (public `https://` address, for links) | none |

## API (Admin only)

- `GET /api/v1/alerts`: the state of every channel. Never a credential; the recipient is masked.
- `POST /api/v1/alerts/{telegram|email}/test`: sends a test and waits for the result. `200` with `delivered` true or
  false, `409` when the channel is off or misconfigured, `429` within 10 seconds of the last test. Each test is written
  to the admin log.

## Adding a channel

Implement `AlertChannel` (`backend/src/main/java/com/agentshield/alerts/`) and register it as a bean in `AlertConfig`.
Grouping, limits, retries, status, the test button and isolation from other channels apply to it automatically. Add its
questions to `scripts/setup-alerts.sh` and its one-line description to `frontend/src/lib/alerts/channels.ts`.

## Limits

- Redaction is pattern-based and can miss things. The tool, resource and reason of a request leave your machine for
  Telegram or your mail provider.
- Waiting alerts are in memory. At shutdown they are sent as one last message if that works within a few seconds; after
  a crash they are lost.
- After a timeout at the wrong moment, a retry can deliver the same alert twice.
- A link in a resource name can be clickable in the alert. Decide in the console, not from a link an agent supplied.
- The limits are per backend instance.
