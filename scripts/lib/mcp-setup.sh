# Shared steps of scripts/setup-mcp-demo.sh and scripts/setup-github-mcp.sh. Sourced, not run.
#
# The caller sets: BACKEND AGENT_NAME AGENT_DESCRIPTION TOOL_NAME TOOL_TYPE MCP_DIR ENV_FILE REPO VENV ROTATE
# and has AGENTSHIELD_ADMIN_API_KEY in the environment. The functions set agent_id and tool_id.

require_admin_key() {
  if [ -z "${AGENTSHIELD_ADMIN_API_KEY:-}" ]; then
    echo "AGENTSHIELD_ADMIN_API_KEY is not set. Run: set -a && source .env && set +a" >&2
    exit 2
  fi
}

require_python() {
  python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' \
    || { echo "python3 3.10 or newer is required." >&2; exit 2; }
}

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
chmod 700 "$TMP_DIR"
BODY="$TMP_DIR/body.json"

# admin METHOD PATH [JSON] -> prints the HTTP status; the response body is left in $BODY (never echoed raw).
admin() {
  local method=$1 path=$2 data=${3:-}
  local args=(-sS -o "$BODY" -w '%{http_code}' -X "$method" "$BACKEND$path"
    -H "X-Admin-API-Key: $AGENTSHIELD_ADMIN_API_KEY" -H 'Content-Type: application/json')
  if [ -n "$data" ]; then args+=(-d "$data"); fi
  curl "${args[@]}" || { echo "Cannot reach the AgentShield backend at $BACKEND." >&2; exit 1; }
}

# field EXPR [ARGS...]: evaluates a Python expression over the JSON body in $BODY (d) and sys.argv (a).
field() {
  local expr=$1; shift
  python3 - "$BODY" "$expr" "$@" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
a = sys.argv[3:]
if isinstance(d, dict) and isinstance(d.get("content"), list):
    d = d["content"]
v = eval(sys.argv[2], {"d": d, "a": a})
print("" if v is None else v)
PY
}

backend_message() { field 'd.get("message", "") if isinstance(d, dict) else ""' 2>/dev/null || true; }

fail() { # message status
  echo "$1 (HTTP $2). $(backend_message)" >&2
  exit 1
}

# write_env: the key goes straight from the response body into the env file; it is never in a shell variable.
write_env() {
  mkdir -p "$MCP_DIR"
  chmod 700 "$MCP_DIR"
  (
    umask 077
    python3 - "$BODY" "$ENV_FILE" "$BACKEND" "$AGENT_NAME" <<'PY'
import json, shlex, sys
body, path, backend, name = sys.argv[1:5]
with open(body) as f:
    d = json.load(f)
key = d.get("apiKey")
if not key:
    sys.exit("The backend response had no API key.")
with open(path, "w") as f:
    f.write(f"export AGENTSHIELD_GATEWAY_URL={shlex.quote(backend)}\n")
    f.write(f"export AGENTSHIELD_AGENT_ID={shlex.quote(name)}\n")
    f.write(f"export AGENTSHIELD_AGENT_UUID={shlex.quote(d['id'])}\n")
    f.write(f"export AGENTSHIELD_AGENT_API_KEY={shlex.quote(key)}\n")
PY
  )
  chmod 600 "$ENV_FILE"
  : > "$BODY"
}

# ensure_agent: registers AGENT_NAME or reuses it, and keeps its key in ENV_FILE.
ensure_agent() {
  echo "Agent '$AGENT_NAME'..."
  status=$(admin POST /api/v1/agents "{\"name\":\"$AGENT_NAME\",\"description\":\"$AGENT_DESCRIPTION\"}")
  if [ "$status" = "201" ]; then
    agent_id=$(field 'd["id"]')
    write_env
    echo "  registered (API key saved to $ENV_FILE, not shown)"
  elif [ "$status" = "409" ]; then
    status=$(admin GET /api/v1/agents)
    [ "$status" = "200" ] || fail "Could not list agents" "$status"
    agent_id=$(field 'next((x["id"] for x in d if x["name"] == a[0]), "")' "$AGENT_NAME")
    [ -n "$agent_id" ] || { echo "The name is taken but the agent was not found in the list." >&2; exit 1; }
    agent_status=$(field 'next((x["status"] for x in d if x["name"] == a[0]), "")' "$AGENT_NAME")
    saved_uuid=""
    if [ -f "$ENV_FILE" ]; then
      saved_uuid=$(sed -n "s/^export AGENTSHIELD_AGENT_UUID=//p" "$ENV_FILE" | tr -d "'\"")
    fi
    if [ "$ROTATE" = "0" ] && [ "$saved_uuid" = "$agent_id" ]; then
      echo "  already registered (status $agent_status); keeping the key saved in $ENV_FILE"
    else
      echo "  already registered (status $agent_status); rotating its key"
      status=$(admin POST "/api/v1/agents/$agent_id/rotate-key")
      [ "$status" = "200" ] || fail "Key rotation failed" "$status"
      write_env
      echo "  new API key saved to $ENV_FILE (not shown). Restart any running proxy."
    fi
    if [ "$agent_status" != "ACTIVE" ]; then
      echo "  warning: the agent is $agent_status, so every call will be denied. Reactivate it in the console (Agents)." >&2
    fi
  else
    fail "Agent registration failed" "$status"
  fi
}

# ensure_tool: registers TOOL_NAME (TOOL_TYPE) if it is missing.
ensure_tool() {
  echo "Tool '$TOOL_NAME'..."
  status=$(admin GET /api/v1/tools)
  [ "$status" = "200" ] || fail "Could not list tools" "$status"
  tool_id=$(field 'next((t["id"] for t in d if t["name"] == a[0]), "")' "$TOOL_NAME")
  if [ -z "$tool_id" ]; then
    status=$(admin POST /api/v1/tools "{\"name\":\"$TOOL_NAME\",\"toolType\":\"$TOOL_TYPE\"}")
    [ "$status" = "201" ] || fail "Could not register tool $TOOL_NAME" "$status"
    tool_id=$(field 'd["id"]')
    echo "  registered"
  else
    tool_status=$(field 'next((t["status"] for t in d if t["name"] == a[0]), "")' "$TOOL_NAME")
    echo "  already registered (status $tool_status), reusing it"
    [ "$tool_status" = "ACTIVE" ] || echo "  warning: the tool is $tool_status, so every call will be denied." >&2
  fi
}

# ensure_grant ACTION...: the agent's grant on the tool becomes exactly these actions.
ensure_grant() {
  local existing shown quoted
  shown=$(printf ', %s' "$@"); shown=${shown:2}
  quoted=$(printf ',"%s"' "$@"); quoted=${quoted:1}
  echo "Grant..."
  status=$(admin GET "/api/v1/permissions/agent/$agent_id")
  [ "$status" = "200" ] || fail "Could not list grants" "$status"
  existing=$(python3 - "$BODY" "$tool_id" "$@" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
for p in d:
    if p["toolId"] == sys.argv[2]:
        print(p["id"], sorted(p["allowedActions"]) == sorted(sys.argv[3:]))
        break
PY
  )
  if [ "${existing#* }" = "True" ]; then
    echo "  $TOOL_NAME: [$shown] already granted"
  else
    if [ -n "$existing" ]; then
      status=$(admin DELETE "/api/v1/permissions/${existing%% *}")
      [ "$status" = "204" ] || fail "Could not replace the $TOOL_NAME grant" "$status"
    fi
    status=$(admin POST /api/v1/permissions "{\"agentId\":\"$agent_id\",\"toolId\":\"$tool_id\",\"allowedActions\":[$quoted]}")
    [ "$status" = "201" ] || fail "Could not grant $TOOL_NAME" "$status"
    echo "  $TOOL_NAME: [$shown] granted"
  fi
}

# ensure_venv: mcp-proxy/.venv with the SDK and the proxy.
ensure_venv() {
  echo "Python environment ($VENV)..."
  [ -d "$VENV" ] || python3 -m venv "$VENV"
  "$VENV/bin/python" -m pip install -q --disable-pip-version-check -e "$REPO/sdk/python" -e "$REPO/mcp-proxy"
  echo "  agentshield-mcp-proxy installed"
}
