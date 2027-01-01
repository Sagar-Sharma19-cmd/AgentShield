#!/usr/bin/env bash
# Sets up one alert channel (docs/alerts.md).
#
#   scripts/setup-alerts.sh telegram     asks for the bot token (hidden); you send the bot a one-time code
#   scripts/setup-alerts.sh email        asks for the sender, the recipient and the app password (hidden)
#
# - Sends a test message first. Only if that works are the settings saved to .env.alerts (git-ignored, mode 0600).
# - Setting up one channel keeps the other channel's settings. Running it again replaces that channel's settings.
# - Secrets are never arguments, never printed, and never in a process list.
# - Another mail server than Gmail: SMTP_HOST=mail.example.com SMTP_PORT=587 scripts/setup-alerts.sh email
#   STARTTLS is always required and the server certificate is always checked.
{ set +x; } 2>/dev/null    # never trace: the secrets would be printed
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$ROOT/.env.alerts"

fail() { echo "setup-alerts: $*" >&2; exit 1; }
usage() { echo "usage: $0 telegram|email   (secrets are asked for, never arguments)" >&2; exit 2; }

[ $# -eq 1 ] || usage
case "$1" in telegram|email) CHANNEL=$1 ;; *) usage ;; esac

python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null \
  || fail "python3 3.10 or newer is required."
[ ! -L "$TARGET" ] || fail ".env.alerts is a symbolic link. Remove it first."
{ exec 3<>/dev/tty; } 2>/dev/null || fail "a terminal is needed to enter the settings. Run this yourself in a terminal."

ask() { # PROMPT -> REPLY
  printf '%s' "$1" >&3
  IFS= read -r REPLY <&3 || fail "cancelled. Nothing was saved."
}
ask_hidden() { # PROMPT -> REPLY
  printf '%s' "$1" >&3
  IFS= read -rs REPLY <&3 || fail "cancelled. Nothing was saved."
  printf '\n' >&3
}

# save PREFIX LINE...: replaces the lines of one channel and keeps every other line of .env.alerts.
save() {
  local prefix=$1 tmp line
  shift
  tmp=$(umask 077 && mktemp "$ROOT/.env.alerts.XXXXXX")
  # shellcheck disable=SC2064
  trap "rm -f '$tmp'" EXIT
  if [ -f "$TARGET" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in "$prefix"*) ;; *) printf '%s\n' "$line" ;; esac
    done < "$TARGET" >> "$tmp"
  else
    printf '# Alert channels, written by scripts/setup-alerts.sh. Holds secrets: never commit or share it.\n' >> "$tmp"
  fi
  # printf is a shell builtin, so the secrets are never in a process argument list.
  printf '%s\n' "$@" >> "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$TARGET"
  trap - EXIT
}

setup_telegram() {
  echo 'Telegram: create a bot with @BotFather. It gives you a token.' >&3
  local token chat
  ask_hidden 'Bot token (not shown): '
  token=$REPLY
  [[ "$token" =~ ^[0-9]{5,20}:[A-Za-z0-9_-]{30,80}$ ]] || fail "that does not look like a bot token. Nothing was saved."
  # Anyone can write to a bot, so the chat is taken only from the message that holds this run's random code.
  chat=$(printf '%s\n' "$token" | telegram find) || fail "the chat was not found. Nothing was saved."
  [[ "$chat" =~ ^-?[0-9]{1,20}$ ]] || fail "Telegram returned no usable chat. Nothing was saved."
  echo "Code received. Sending a test message..."
  printf '%s\n%s\n' "$token" "$chat" | telegram send || fail "the test message was not sent. Nothing was saved."
  save AGENTSHIELD_ALERTS_TELEGRAM_ \
    "AGENTSHIELD_ALERTS_TELEGRAM_ENABLED=true" \
    "AGENTSHIELD_ALERTS_TELEGRAM_BOT_TOKEN=$token" \
    "AGENTSHIELD_ALERTS_TELEGRAM_CHAT_ID=$chat"
}

# telegram find|send: the token (and chat id) come from stdin. Errors never show the URL, which holds the token, and a
# redirect is an error, so the token is never sent to another address.
telegram() {
  python3 -I -c '
import json, secrets, sys, time, urllib.error, urllib.request
API = "https://api.telegram.org"
WAIT_SECONDS = 300
mode = sys.argv[1]
lines = sys.stdin.read().split("\n")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

opener = urllib.request.build_opener(NoRedirect)

def call(method, body, timeout=10):
    request = urllib.request.Request(API + "/bot" + lines[0] + "/" + method,
                                     json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        with opener.open(request, timeout=timeout) as response:
            return json.load(response)["result"]
    except urllib.error.HTTPError as e:
        sys.exit({400: "Telegram refused the chat.", 401: "Telegram refused the bot token.",
                  403: "Telegram refused the chat. Is the bot blocked?", 404: "Telegram refused the bot token.",
                  409: "Another program or a webhook is reading this bot. Stop it, or create a new bot."}.get(
                      e.code, "Telegram gave an unexpected answer (code " + str(e.code) + ")."))
    except Exception as e:
        sys.exit("Could not reach Telegram (" + type(e).__name__ + ").")

def find():
    name = "".join(c for c in str(call("getMe", {}).get("username", "")) if c.isascii() and (c.isalnum() or c == "_"))
    code = "agentshield-" + secrets.token_hex(6)
    print("\nOpen @" + name + " in Telegram, press Start, and send it exactly this message:\n\n  " + code
          + "\n\nWaiting up to 5 minutes...", file=sys.stderr, flush=True)
    end = time.monotonic() + WAIT_SECONDS
    offset = 0
    while time.monotonic() < end:
        for update in call("getUpdates", {"offset": offset, "timeout": 20, "allowed_updates": ["message"]}, 30):
            offset = update["update_id"] + 1
            message = update.get("message") or {}
            if message.get("text") == code:
                return message["chat"]["id"]
    sys.exit("The code did not arrive.")

if mode == "send":
    call("sendMessage", {"chat_id": lines[1], "text": "AgentShield test alert. Alerts can reach you here."})
else:
    print(find())
' "$1"
}

setup_email() {
  local host=${SMTP_HOST:-smtp.gmail.com} port=${SMTP_PORT:-587} from to password
  local address='^[A-Za-z0-9.!#%&*+/=?^_{|}~-]{1,64}@[A-Za-z0-9.-]{1,253}$'
  [[ "$host" =~ ^[A-Za-z0-9.-]{1,253}$ && "$port" =~ ^[0-9]{1,5}$ ]] || fail "SMTP_HOST or SMTP_PORT is not valid."
  cat >&3 <<EOF
Email through $host:$port.
Gmail needs an app password (https://myaccount.google.com/apppasswords), not your normal password.
EOF
  ask 'Sender address: '
  from=$REPLY
  [[ "$from" =~ $address ]] || fail "that is not an email address this script accepts. Nothing was saved."
  ask 'Recipient address: '
  to=$REPLY
  [[ "$to" =~ $address ]] || fail "that is not an email address this script accepts. Nothing was saved."
  ask_hidden 'App password (not shown): '
  password=$REPLY
  # Google shows app passwords in groups of four letters; the spaces are not part of it.
  if [ "$host" = smtp.gmail.com ]; then password=${password//[[:space:]]/}; fi
  [ -n "$password" ] || fail "the app password is empty. Nothing was saved."
  # The file is read by Docker Compose and by the shell. Inside single quotes both take everything else literally.
  [[ "$password" != *[\'\\]* && "$password" != *[[:cntrl:]]* ]] \
    || fail "a password with ' or \\ or a control character is not supported. Nothing was saved."
  echo "Sending a test email..."
  printf '%s\n' "$host" "$port" "$from" "$to" "$password" | send_test_email \
    || fail "the test email was not sent. Nothing was saved."
  save AGENTSHIELD_ALERTS_EMAIL_ \
    "AGENTSHIELD_ALERTS_EMAIL_ENABLED=true" \
    "AGENTSHIELD_ALERTS_EMAIL_SMTP_HOST=$host" \
    "AGENTSHIELD_ALERTS_EMAIL_SMTP_PORT=$port" \
    "AGENTSHIELD_ALERTS_EMAIL_FROM='$from'" \
    "AGENTSHIELD_ALERTS_EMAIL_TO='$to'" \
    "AGENTSHIELD_ALERTS_EMAIL_PASSWORD='$password'"
}

# Reads host, port, sender, recipient and password from stdin. Nothing is sent before the encryption is verified.
send_test_email() {
  python3 -I -c '
import smtplib, ssl, sys
from email.message import EmailMessage
host, port, sender, recipient, password = sys.stdin.read().split("\n")[:5]
mail = EmailMessage()
mail["Subject"] = "[AgentShield] Test alert"
mail["From"] = sender
mail["To"] = recipient
mail["Auto-Submitted"] = "auto-generated"
mail.set_content("This is a test from scripts/setup-alerts.sh. Alerts can reach you here.\n")
try:
    smtp = smtplib.SMTP(host, int(port), local_hostname="localhost", timeout=10)
    try:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(sender, password)
        smtp.send_message(mail)
    finally:
        smtp.close()  # no QUIT: a failed goodbye must not hide the result
except smtplib.SMTPNotSupportedError:
    sys.exit("The mail server does not offer STARTTLS or a login. The password was not sent.")
except smtplib.SMTPAuthenticationError:
    sys.exit("The mail server refused the sender address or app password.")
except ssl.SSLError:
    sys.exit("The mail server certificate could not be verified. The password was not sent.")
except smtplib.SMTPResponseException as e:
    sys.exit("The mail server refused the message (code " + str(e.smtp_code) + ").")
except Exception as e:
    sys.exit("Could not send through the mail server (" + type(e).__name__ + ").")
'
}

"setup_$CHANNEL"
exec 3>&-

cat <<EOF

The test was sent and the $CHANNEL settings are saved in .env.alerts (mode 0600, not shown).
Restart the backend to use them:

  docker compose up -d backend

With Maven instead: set -a && source .env && source .env.alerts && set +a, then start it again.
Status and a test button: Settings > Alerts in the console. To switch the channel off, set
AGENTSHIELD_ALERTS_${CHANNEL^^}_ENABLED=false in .env.alerts and restart the backend.
EOF
