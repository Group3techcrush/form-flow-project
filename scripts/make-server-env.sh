#!/usr/bin/env bash
# Creates the server's .env from .env.example with new random passwords (docs/DEPLOY_AZURE.md).
# Usage: scripts/make-server-env.sh <site address>
# Example: scripts/make-server-env.sh formflow-demo.uksouth.cloudapp.azure.com
set -euo pipefail
cd "$(dirname "$0")/.."

site="${1:-}"
if [ -z "$site" ]; then
  echo "Usage: scripts/make-server-env.sh <site address>"
  echo "Example: scripts/make-server-env.sh formflow-demo.uksouth.cloudapp.azure.com"
  exit 1
fi
site="${site#https://}"
site="${site#http://}"
site="${site%/}"
if ! [[ "$site" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ && "$site" == *.* ]]; then
  echo "\"$site\" does not look like a site name. Use only the name, for example formflow-demo.uksouth.cloudapp.azure.com"
  exit 1
fi
if [ -e .env ]; then
  echo ".env already exists, so nothing was changed. It holds the database passwords:"
  echo "replacing it would lock the app out of the existing database."
  exit 1
fi

umask 077
tmp=$(mktemp .env.XXXXXX)
trap 'rm -f "$tmp"' EXIT
sed \
  -e "s/^POSTGRES_SUPERUSER_PASSWORD=.*/POSTGRES_SUPERUSER_PASSWORD=$(openssl rand -hex 24)/" \
  -e "s/^DB_APP_PASSWORD=.*/DB_APP_PASSWORD=$(openssl rand -hex 24)/" \
  -e "s/^DB_MIGRATE_PASSWORD=.*/DB_MIGRATE_PASSWORD=$(openssl rand -hex 24)/" \
  -e "s/^SITE_ADDRESS=.*/SITE_ADDRESS=$site/" \
  -e "s/^HTTP_PORT=.*/HTTP_PORT=80/" \
  -e "s/^HTTPS_PORT=.*/HTTPS_PORT=443/" \
  .env.example > "$tmp"
if grep -q '^[A-Z_]*=.*CHANGE_ME' "$tmp"; then
  echo "Some CHANGE_ME values were not replaced. Nothing was written."
  exit 1
fi
mv "$tmp" .env
trap - EXIT
echo "Created .env for https://$site (only your user can read it)."
echo "It holds the database passwords: never share it or commit it."
