#!/usr/bin/env bash
# One time preparation of a fresh Ubuntu server for FormFlow (docs/DEPLOY_AZURE.md).
# Installs Docker from Ubuntu's own packages and adds swap so a small VM can build the images.
# Safe to run again. Usage: scripts/server-setup.sh
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  echo "Run this as your normal user (it uses sudo where needed), not as root."
  exit 1
fi

echo "1. Installing updates and Docker (this can take a few minutes)..."
sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q docker.io docker-compose-v2 git curl
sudo systemctl enable --now docker

echo "2. Letting $USER run docker without sudo..."
sudo usermod -aG docker "$USER"

echo "3. Adding 2 GB of swap (extra memory on disk, needed to build on a 1 GB VM)..."
if grep -qx /swapfile <<< "$(swapon --show=NAME --noheadings)"; then
  echo "   Swap already on."
else
  if [ ! -f /swapfile ]; then
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile >/dev/null
  fi
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo
docker_version=$(sudo docker version --format '{{.Server.Version}}')
compose_version=$(sudo docker compose version --short)
echo "Done. Docker $docker_version, Compose $compose_version."
echo "IMPORTANT: log out (type exit) and connect again with ssh, so the docker group applies."
