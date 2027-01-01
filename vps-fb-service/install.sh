#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo " OnlineEarning — Facebook VPS API Setup"
echo "=========================================="

SUDO=""
SUDO_E=""
if [ "$(id -u)" -ne 0 ]; then
  SUDO="sudo"
  SUDO_E="sudo -E"
fi

export DEBIAN_FRONTEND=noninteractive

echo "[1/5] Updating apt & installing prerequisites..."
$SUDO apt-get update -y
$SUDO apt-get install -y curl ca-certificates gnupg git openssl

NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJ=$(node -v | sed 's/^v\([0-9]*\).*/\1/')
  if [ "$NODE_MAJ" -ge 20 ]; then
    NEED_NODE=0
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  echo "[2/5] Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO_E bash -
  $SUDO apt-get install -y nodejs
else
  echo "[2/5] Node.js $(node -v) already installed."
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "[3/5] Installing PM2 process manager..."
  $SUDO npm install -g pm2
fi

echo "[4/5] Syncing /opt/oe-fb-service from GitHub..."
TMP_CLONE="/tmp/oe-repo-sync-$$"
rm -rf "$TMP_CLONE"
git clone --depth 1 --filter=blob:none --sparse https://github.com/onlineearningcv/onlineearning.git "$TMP_CLONE"
cd "$TMP_CLONE"
git sparse-checkout set vps-fb-service

$SUDO mkdir -p /opt/oe-fb-service/data
$SUDO cp -rf "$TMP_CLONE/vps-fb-service/"* /opt/oe-fb-service/
rm -rf "$TMP_CLONE"

if [ ! -f /opt/oe-fb-service/.env ]; then
  RAND_KEY="oe_fb_vps_$(openssl rand -hex 16)"
  $SUDO bash -c "cat > /opt/oe-fb-service/.env <<EOF
PORT=4100
VPS_API_KEY=$RAND_KEY
FB_VPS_DATA_DIR=/opt/oe-fb-service/data
META_ACCESS_TOKEN=
EOF"
  $SUDO chmod 600 /opt/oe-fb-service/.env
fi

echo "[5/5] Installing dependencies & starting oe-fb-api..."
cd /opt/oe-fb-service
npm install --no-audit --no-fund
pm2 delete oe-fb-api >/dev/null 2>&1 || true
pm2 start server.mjs --name oe-fb-api --update-env
pm2 save

sleep 2
echo ""
echo "Health check:"
curl -s http://127.0.0.1:4100/health || true
echo ""
echo "=========================================="
echo " Setup Complete!"
echo " Env File (VPS_API_KEY): /opt/oe-fb-service/.env"
echo " Next Step:"
echo "  1) In Daytona UI, set Auto-Pause to Off / Disabled if keeping live."
echo "  2) Open Daytona 'Previews' tab for port 4100 OR run:"
echo "       bash /opt/oe-fb-service/start-tunnel.sh"
echo "=========================================="
