# OnlineEarning — Facebook Task Verification Microservice (`vps-fb-service`)

Standalone Node.js 22 + Express verification & anti-fraud microservice designed for your Linux/Daytona VPS (`PORT=4100`).

## Quick 1-Line Install (Debian / Ubuntu)
```bash
curl -fsSL https://raw.githubusercontent.com/onlineearningcv/onlineearning/main/vps-fb-service/install.sh | bash
```

## Public HTTPS URL Options
1. **Daytona `Previews` Tab:** Expose port `4100` cleanly from the Previews tab.
2. **Cloudflare Quick Tunnel (Zero Port Forwarding):**
   ```bash
   bash /opt/oe-fb-service/start-tunnel.sh
   ```
   Copy the generated `https://*.trycloudflare.com` URL (disable Daytona auto-pause for continuous uptime).

## Endpoints
- `GET /health` — Server CPU/memory/status.
- `POST /api/fb-task/session` (`x-api-key`) — Guided unique identity & 18-char CSPRNG strong password.
- `POST /api/fb-task/check-profile` (`x-api-key`) — Canonical Facebook URL normalization, duplicate block, 4-try pause guard, and optional Meta Graph API check (`META_ACCESS_TOKEN`).
- `POST /api/fb-task/verify-proof` (`x-api-key`) — Perceptual `dHash` + `SHA-256` screenshot deduplication & WebP compression.
- `GET /api/fb-task/stats` (`x-api-key`) — Admin counts & recent submissions.
