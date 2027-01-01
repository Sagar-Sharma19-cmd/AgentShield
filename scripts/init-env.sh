#!/usr/bin/env bash
# Creates .env from .env.example with random secrets and a random database password.
#
#   scripts/init-env.sh
#
# - Refuses to run when .env already exists: it never overwrites or edits one.
# - .env is created with mode 0600 (readable by you only).
# - Prints variable names only, never a value. Values are hex, so .env works for Docker Compose and for `source .env`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXAMPLE="$ROOT/.env.example"
TARGET="$ROOT/.env"

fail() { echo "init-env: $*" >&2; exit 1; }

random_hex() {  # 32 random bytes as 64 hex characters
  local value
  value="$(head -c 32 /dev/urandom | od -An -v -tx1 | tr -d ' \n')"
  [ "${#value}" -eq 64 ] || fail "could not read random bytes from /dev/urandom."
  printf '%s' "$value"
}

[ -f "$EXAMPLE" ] || fail "$EXAMPLE not found."
if [ -e "$TARGET" ] || [ -L "$TARGET" ]; then
  fail ".env already exists and was not changed. Move it away first if you really want a new one (new secrets
  invalidate existing agent keys, and a new database password does not match an existing database volume)."
fi

DB_PASSWORD="$(random_hex)"
PEPPER="$(random_hex)"
ADMIN_KEY="$(random_hex)"
TOKEN_SECRET="$(random_hex)"

# Build the whole file in memory first, so an error cannot leave a half-written .env.
content=""
filled=" "
while IFS= read -r line || [ -n "$line" ]; do
  name="${line%%=*}"
  case "$line" in
    POSTGRES_PASSWORD=*|SPRING_DATASOURCE_PASSWORD=*) line="$name=$DB_PASSWORD"; filled="$filled$name " ;;
    AGENTSHIELD_API_KEY_PEPPER=*)                     line="$name=$PEPPER"; filled="$filled$name " ;;
    AGENTSHIELD_ADMIN_API_KEY=*)                      line="$name=$ADMIN_KEY"; filled="$filled$name " ;;
    AGENTSHIELD_DECISION_TOKEN_SECRET=*)              line="$name=$TOKEN_SECRET"; filled="$filled$name " ;;
  esac
  content="$content$line"$'\n'
done < "$EXAMPLE"

for name in POSTGRES_PASSWORD SPRING_DATASOURCE_PASSWORD AGENTSHIELD_API_KEY_PEPPER AGENTSHIELD_ADMIN_API_KEY \
            AGENTSHIELD_DECISION_TOKEN_SECRET; do
  case "$filled" in *" $name "*) ;; *) fail "$name is missing from .env.example; nothing was written." ;; esac
done

# noclobber makes the creation itself fail if .env appeared in the meantime.
umask 077
set -o noclobber
printf '%s' "$content" > "$TARGET" || fail "could not create .env."
chmod 600 "$TARGET"

echo "Created .env (mode 0600) with random values for:"
for name in $filled; do echo "  - $name"; done
echo "Keep this file private and backed up. Next: docker compose up --build"
