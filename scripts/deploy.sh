#!/usr/bin/env bash
# Builds and starts FormFlow on a server with HTTPS, or updates it to the latest main.
# Run it for the first deploy and again for every update (docs/DEPLOY_AZURE.md).
# Before an update it saves a database backup in backups/. It never deletes data.
# Usage: scripts/deploy.sh            (pulls the latest code first)
#        scripts/deploy.sh --no-pull  (deploys the code exactly as it is checked out)
set -euo pipefail
cd "$(dirname "$0")/.."
# Code files must stay readable by the non root user inside the containers.
# Only the backups are private (see step 2), so no strict umask here.
umask 022

dc() { docker compose -f docker-compose.yml -f docker-compose.https.yml "$@"; }

# One deploy at a time, whether started by hand or by GitHub Actions.
exec 9> "${HOME}/.formflow-deploy.lock"
if ! flock -n 9; then
  echo "Another deploy is running. Wait for it to finish, then try again."
  exit 75
fi

[ -f .env ] || { echo "No .env yet. Create it first: scripts/make-server-env.sh <site address>"; exit 1; }
site=$(sed -n 's/^SITE_ADDRESS=//p' .env | tail -n 1)
[ -n "$site" ] || { echo "SITE_ADDRESS is empty in .env."; exit 1; }
https_port=$(sed -n 's/^HTTPS_PORT=//p' .env | tail -n 1)
https_port="${https_port:-443}"

if [ "${1:-}" != "--no-pull" ]; then
  echo "1. Getting the latest code..."
  git pull --ff-only
  # Repair files that an earlier version of this script pulled as owner only.
  git ls-files -z | xargs -0 chmod go+r
  git ls-files -z | xargs -0 -n1 dirname | sort -u | xargs chmod go+rx
else
  echo "1. Using the code as it is checked out."
fi

# 2. Backup before changing anything, when the database already exists.
if grep -qx postgres <<< "$(dc ps --status running --services)"; then
  echo "2. Backing up the database..."
  mkdir -p backups
  chmod 700 backups
  file="backups/formflow-before-deploy-$(date -u +%Y%m%dT%H%M%SZ).dump"
  # Backups hold personal data: readable by this user only.
  # shellcheck disable=SC2016  # the variables are expanded inside the postgres container
  ( umask 077; dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' > "$file" )
  if ! grep -q 'TABLE DATA public' <<< "$(dc exec -T postgres pg_restore --list < "$file")"; then
    echo "The backup $file looks wrong, so nothing was deployed."
    exit 1
  fi
  echo "   Saved $file (all backups: $(du -sh backups | cut -f1), disk free: $(df -h --output=avail . | tail -n 1 | tr -d ' '))"
else
  echo "2. No running database yet (first deploy), so there is nothing to back up."
fi

echo "3. Building the images (several minutes on a small VM)..."
GIT_SHA=$(git rev-parse HEAD)
BUILD_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ)
version=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' backend/package.json | head -n 1)
APP_VERSION="${version:-0.0.0}+${GIT_SHA:0:7}"
export GIT_SHA BUILD_TIME APP_VERSION
dc build --pull

echo "4. Starting (database, then migrations, then the API, the website and HTTPS)..."
dc up -d --remove-orphans

echo "5. Checking https://$site ..."
for _ in $(seq 1 30); do
  if body=$(curl -fsS --max-time 5 --resolve "$site:$https_port:127.0.0.1" "https://$site:$https_port/api/version" 2>/dev/null); then
    echo "   Live: $body"
    echo
    echo "Done. Open https://$site in your browser."
    exit 0
  fi
  sleep 5
done

echo "The site did not answer over HTTPS within 150 seconds. Useful checks:"
echo "  docker compose -f docker-compose.yml -f docker-compose.https.yml ps -a"
echo "  docker compose -f docker-compose.yml -f docker-compose.https.yml logs --tail=50 caddy backend"
exit 1
