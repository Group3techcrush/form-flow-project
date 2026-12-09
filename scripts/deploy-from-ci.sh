#!/usr/bin/env bash
# Entry point for automatic deploys from GitHub Actions (.github/workflows/deploy.yml).
# The deploy key in ~/.ssh/authorized_keys is restricted to this script:
#   restrict,command="/home/azureuser/formflow/scripts/deploy-from-ci.sh" ssh-ed25519 AAAA... formflow-github-deploy
# so whatever the client asks to run, only this runs. The client's request
# (SSH_ORIGINAL_COMMAND) must be the full commit id it wants live, and it is
# deployed only when it is the latest commit of main. Anything else is refused.
set -euo pipefail
cd "$(dirname "$0")/.."

sha="${SSH_ORIGINAL_COMMAND:-}"
if ! [[ "$sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Refused: expected the 40 character commit id to deploy."
  exit 2
fi

git fetch --quiet origin main
latest=$(git rev-parse origin/main)
if [ "$latest" != "$sha" ]; then
  # A newer merge landed meanwhile; its own workflow run deploys it once its checks pass.
  echo "SKIPPED: main is now at ${latest:0:7}, newer than ${sha:0:7}. The newer commit deploys on its own."
  exit 0
fi

echo "Deploying ${sha:0:7} from GitHub Actions."
exec scripts/deploy.sh
