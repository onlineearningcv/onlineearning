#!/usr/bin/env bash
set -euo pipefail

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  SUDO="sudo"
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "Installing cloudflared (official Cloudflare amd64 binary)..."
  curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb -o /tmp/cloudflared.deb
  $SUDO dpkg -i /tmp/cloudflared.deb
  rm -f /tmp/cloudflared.deb
fi

echo "Starting Cloudflare Quick Tunnel to http://127.0.0.1:4100 ..."
echo "Copy the https://*.trycloudflare.com URL shown below and paste it into Admin Portal!"
cloudflared tunnel --url http://127.0.0.1:4100
