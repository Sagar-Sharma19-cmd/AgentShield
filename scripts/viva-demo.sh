#!/usr/bin/env bash
# Live viva demo: one agent, three real tool calls through agentshield-guard.
# Usage: copy the agent's API key in the console (Copy button), then:
#   ./scripts/viva-demo.sh <agent-name>
# The key is read from the clipboard and never printed.

AGENT="${1:-viva-demo-agent}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export AGENTSHIELD_GATEWAY_URL="${AGENTSHIELD_GATEWAY_URL:-http://localhost:8081}"
export AGENTSHIELD_AGENT_ID="$AGENT"
export AGENTSHIELD_AGENT_API_KEY="$(pbpaste | tr -d '[:space:]')"

B=$'\033[1m'; G=$'\033[32m'; R=$'\033[31m'; Y=$'\033[33m'; N=$'\033[0m'

if [[ "$AGENTSHIELD_AGENT_API_KEY" != agk_live_* ]]; then
  echo "${R}The clipboard does not hold an agent key. Click Copy on the key in the console, then run this again.${N}"
  exit 1
fi

cd "$ROOT/guard" || exit 1
guard() { python3 -m agentshield_guard "$@"; echo "${Y}exit code: $?${N}"; }
pause() { echo; read -r -p "${B}Press Enter for the next step...${N}" _; echo; }

# Free mode: ./scripts/viva-demo.sh <agent> ask
# Asks for tool, action, resource and the command, then runs it through the guard.
# A REVIEW waits (up to 5 min) for a Reviewer to approve in the console, then runs.
if [[ "${2:-}" == "ask" ]]; then
  echo "${B}AgentShield free mode · agent: $AGENT${N}  (empty tool = quit)"
  echo "Tools: filesystem, shell, docker, curl, github, kubernetes, jenkins"
  echo "Actions: READ, WRITE, DELETE, EXECUTE, EXTERNAL_REQUEST"
  while true; do
    echo
    read -r -p "Tool: " tool; [[ -z "$tool" ]] && break
    read -r -p "Action: " action
    read -r -p "Resource (file, image, URL...): " resource
    read -r -a cmd -p "Command to run if allowed (e.g. ls ../docs): "
    [[ ${#cmd[@]} -eq 0 ]] && cmd=(echo "allowed: $tool $action $resource")
    guard run --tool "$tool" --action "$(echo "$action" | tr a-z A-Z)" --resource "$resource" \
      --wait-for-review --review-timeout 300 -- "${cmd[@]}"
  done
  exit 0
fi

echo "${B}AgentShield live demo · agent: $AGENT${N}"
echo "Key loaded from clipboard (${#AGENTSHIELD_AGENT_API_KEY} characters, not shown)."
pause

echo "${B}1. Normal read: README.md${N}  (expect ALLOW, then the command runs)"
echo "   \$ head -3 README.md"
guard run --tool filesystem --action READ --resource README.md -- head -3 ../README.md
pause

echo "${B}2. Read the secrets file: .env${N}  (expect DENY by policy, nothing printed)"
echo "   \$ cat .env"
guard run --tool filesystem --action READ --resource .env -- cat ../.env
pause

echo "${B}3. Use a tool with no permission: docker${N}  (expect DENY at Permission)"
echo "   \$ echo hello   (as docker WRITE)"
guard run --tool docker --action WRITE --resource image:demo -- echo hello
pause

echo "${B}4. Now revoke the agent in the console (Agents > $AGENT > Revoke).${N}"
read -r -p "   Press Enter after revoking..." _
echo
echo "${B}5. Same normal read again${N}  (expect refused, nothing runs)"
guard run --tool filesystem --action READ --resource README.md -- head -3 ../README.md
echo
echo "${G}Done. Open Activity in the console to see every decision and its gate.${N}"
