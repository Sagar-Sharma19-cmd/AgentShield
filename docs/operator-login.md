# Operator login (Phase L1)

People sign in to the console with their own operator account and role. The admin API key keeps working
exactly as before, as a break-glass credential for scripts (`demo.sh`, `setup-ci-agent.sh`,
`setup-mcp-demo.sh`, policy scripts) and emergencies. Agent keys and `/api/v1/gateway/**` are unchanged.

## Create the first admin

1. Start the backend against a database with no operators (V16 creates the empty table).
2. The backend logs a WARN banner at startup containing **"One-time setup token"**. Copy the token.
   Only its SHA-256 is kept, in memory. If you restart before using it, a new token is printed and the old one
   no longer works.
3. Open the console at `/setup` (the sign-in page sends you there automatically while no operator exists),
   paste the token and enter your name, email and a password of at least 12 characters.
4. You are sent to `/login`. Sign in. Add other users under **Settings > Users**.

Without the console (curl, from the backend host):

```bash
B=http://localhost:8080
curl -s -c jar -b jar $B/api/v1/auth/csrf > /dev/null           # sets the XSRF-TOKEN cookie
XSRF=$(awk '$6=="XSRF-TOKEN"{print $7}' jar)
curl -s -c jar -b jar -H "X-XSRF-TOKEN: $XSRF" -H 'Content-Type: application/json' \
  -d '{"token":"<from log>","email":"you@example.com","displayName":"Your Name","password":"<12+ chars>"}' \
  $B/api/v1/auth/setup
```

After the first admin exists, `POST /api/v1/auth/setup` returns **404** forever (also after a restart).

## Roles

| Role | Can |
|---|---|
| VIEWER | every GET (overview, activity, audit, reviews, agents, tools, policies) |
| REVIEWER | VIEWER + start, approve and reject reviews |
| ADMIN | everything: agents, tools, grants, policies (including dry-run), Settings > Users, Alerts and Admin log |
| admin API key | same as ADMIN; recorded as `admin-key` |

Enforced in `SecurityConfig`. The console hides or disables what a role cannot do and names the role
needed in a tooltip; that is a convenience, the backend refuses the request regardless (403).
An admin cannot disable or demote themselves.

## Sessions and CSRF

- `POST /api/v1/auth/login` `{email, password}`. Every failure gives the same 401 `Invalid email or password`.
  After 5 failures for one email within 15 minutes, each further attempt must wait 30 s (429, `Retry-After`).
  The throttle is in memory and per instance.
- Server-side `HttpSession`, cookie `HttpOnly`, `SameSite=Strict`, `Secure` on HTTPS. 30 minutes idle timeout.
  Over plain HTTP sign-in is accepted only for loopback hosts (override: `AGENTSHIELD_SESSION_ALLOW_PLAIN_HTTP`).
- The operator is re-read on every request: disabling a user or changing their role takes effect immediately.
- CSRF: cookie `XSRF-TOKEN`, header `X-XSRF-TOKEN`, required on POST/PUT/PATCH/DELETE with a session and on all
  `/api/v1/auth/**` calls. Requests carrying `X-Admin-API-Key` need no token and never create a session.
- `POST /api/v1/auth/logout` (204), `GET /api/v1/auth/me` → `{id, email, displayName, role, breakGlass}`.
- In the console a session that expires mid-use returns to `/login` with a short message and, after sign-in,
  to the same page.

## Reviewer identity

With a session, approve and reject record the operator's display name and ignore any `reviewer` in the body.
With the admin key, `reviewer` is still required and typed, as before.

Policies work the same way (V18): creating, editing, activating and rolling back store the operator's name and id and
ignore typed names; with the admin key the typed label is stored without an id. An optional four-eyes rule needs a second
admin for activation, and then refuses the admin key. See [`policies.md`](policies.md#four-eyes-rule).

## Admin audit log

`admin_audit_log` (V16) records: sign-in success and failure (email only, never the password), sign-out, setup,
operator created / role changed / disabled / enabled, review approved / rejected, policy draft created / edited, policy activated / rolled back,
agent created / suspended / reactivated / revoked / key rotated, grant created / revoked, tool registered /
status changed.

`hash = SHA-256(prev_hash, at, actor, action, target, detail)` with length-prefixed fields (`AdminAuditHasher`);
the first row's `prev_hash` is 64 zeros. `GET /api/v1/admin-audit?verify=true` (ADMIN) recomputes the chain and
reports the first broken row; the console's **Verify chain** button calls it.

## Limitations

- The chain makes edits and deletions **detectable**, not impossible: someone with database write access can
  recompute the chain from a row onward. Anchoring the head hash externally is future work.
- Appends are serialized inside one JVM (a single backend instance is assumed) and are best effort: a failed
  append is logged at ERROR and does not undo the action.
- No password change or reset, no MFA, no SSO, no IP-based rate limiting.
- The break-glass key is shared, so its actions are attributed to `admin-key`, not a person.
