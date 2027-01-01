# OnlineEarning Platform Upgrade — Architecture, Configuration & Migrations

## Summary of Documented Changes (Preserving Existing Brand & Data)
1. **Brand & App Labeling:** Preserved `OnlineEarning` as the primary brand across Web (`v2.0.3`), Gateway Server, Standalone Withdraw-Only Telegram Mini App (`/tg-app`), Official User APK (`v2.0.3`), Admin APK (`v2.0.3`), and Buyer APK (`v2.0.3`), and explicitly labeled the Android User App as **Official App** across Login and AppBar headers.
2. **Standalone Telegram Mini App (`/tg-app`, `v2.0.3`):** Completely decoupled `/tg-app` from website header/footer chrome, website email/password/Google login, floating support chatbot icon, and website verification gates. Syncs balance (including ₹5 TG bind bonus + deposits + task rewards), saved Bank A/C, and withdrawals directly via Telegram ID (`WebApp.initData` + signed bot URL token) through `/api/tg-app/bootstrap`, `/api/tg-app/bank`, and `/api/tg-app/withdraw`, with Admin approval controls in Telegram Hub.
3. **Active Task Catalog & Upcoming Facebook Work:** Kept ONLY **Email Task (`smart_gmail`)** and **WhatsApp Share Task (`whatsapp_share`)** active on Web Dashboard, Services, and Official Android App; cleaned deprecated default tasks (`task_special`, `task_tg`, `task_survey`, `task_image`), and surfaced a view-only **Facebook Account Creation — Coming Soon (Earn ₹5 – ₹9 per Facebook Account)** upcoming work preview.
3. **Telegram Bot Auto-Heal Webhook (`v2.0.2`):** `/api/telegram/webhook` returns `503` when `TELEGRAM_BOT_TOKEN` is uninitialized (preventing dropped Telegram messages across ephemeral container restarts), and `AdminDesk` + `AdminTelegramBotTester` automatically re-push Firestore `config/telegramSettings` when Render reports an unconfigured state.
2. **Admin-Only Approved Gmail Security Vault & 2FA Verifier (`v2.0.1`):** Added `AdminGmailSecurityModal` + `gmailSecurityVault.ts` exclusively in Admin Portal (`/admin`): strong 18-character random password suggester (via `shared/gmailIdentity.mjs`), automatic immutable `passwordBackups[]` history when rotating passwords, live RFC 6238 HMAC-SHA1 6-digit TOTP generator + QR, and `🛡️ Authenticator Verified` verification badge. All rotated passwords, old backups, and TOTP setup secrets are encrypted with AES-256-GCM inside strictly Admin-only Firestore (`admins/GMAILSEC_*`) and RTDB (`adminSecurity/gmailVault/*`) paths — never written back to `submissions/{subId}` so regular submitters cannot access them. When assigning Approved Gmails to Buyers, `adminAssignGmailsToBuyerBatch` automatically delivers the hardened Admin Vault password if present.
2. **Strict Daily Task Transition (30-Day Streak Primary + Preserved 100-Box Data):**
   - Replaced the strict daily 100-box schedule with a flexible **30-Day Activity & Streak Tracker** (`DailyStreakSection.tsx` on Web, `DailyStreakScreen` on Android Official App).
   - Preserved all existing users' `specialLoginBoxes` and `specialTaskRequests` data intact; Admins and existing members can switch into **Special 100-Box (Archived Data)** via a clean toggle without losing history.
3. **Withdrawal Rules Preserved + Buyer Utilities Added:**
   - Wallet withdrawals remain **Bank-only (`₹25 / ₹50 / ₹75 / ₹100 / >₹100`) with the 25% Tax reserve**, global 1-account Bank Lock, and live facial check.
   - **Mobile Recharge & Buyer Experience Feedback** (`BuyerRechargeFeedback.tsx`) live inside **Buyer Store** and **Payments & Disputes**, preserving separation between Store/Utility UPI checkouts and Withdrawal ledger rules.

---

## Configuration & Environment Variables (`.env` / Render)
See [`.env.example`](../.env.example):
- `PORT`: Express server port (default `3100`).
- `UPI_ID`, `MERCHANT_NAME`: FamPay / UPI merchant ID and display payee name (`8544253547@fam`, `Sunny121521`).
- `API_KEY`: Shared key protecting Admin endpoints (`/api/orders`, `/api/orders/:orderId/reverse`, `/api/admin/spin/appeals`, `/api/webhook/notification`, `/api/config/email`).
- `PAYMENT_HMAC_SECRET`: HMAC-SHA256 signing secret used to sign & cryptographically verify FamPay payment receipts (`/api/orders/:orderId/receipt`).
- `SPIN_SALT`: Privacy-preserving HMAC salt used for IP, device identifier, and opt-in facial hash indexing in `server/spinEngine.mjs`.
- `GATEWAY_DATA_DIR`: Durable storage directory for `db.json`. Defaults automatically to `/var/data/oe-famapp-data` if a Render Persistent Disk is mounted, `.oe-gateway-data` on local hosts, or `os.tmpdir()` if filesystem is read-only.
- `ORDER_EXPIRY_MINUTES`: Checkout QR active window (clamped `1..2`, default `2`).
- `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_POLL_SECONDS`: Required for automated FamApp/UPI email verification (`INBOX` & `[Gmail]/Spam`).
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID`, `TELEGRAM_GROUP_ID`, `PUBLIC_GATEWAY_URL`: Powers the Admin-testing Telegram Join Bot (`server/telegramBot.mjs`) verifying both Channel & Group membership via `getChatMember` (Webhook on Render / Polling locally).

---

## Database & Firestore Security Rules Migrations
1. **Updated [`firestore.rules`](../firestore.rules):**
   - Added `'spin_collect'` claim validation under `match /bonusClaims/{claimId}` (`request.resource.data.type == 'spin_collect' && request.resource.data.status == 'Pending' && request.resource.data.amount == 100`), while keeping `'signup'` and `'telegram_join'` capped at `<= 50`.
   - Deploy updated rules before releasing ₹100 Spin Collection into production:
     ```bash
     firebase deploy --only firestore:rules
     ```
2. **Firestore Subcollection Paths Used (Already Allowed by `users/{uid}/private/{docId}`):**
   - `users/{uid}/private/activityStreak` — Stores `currentStreak`, `longestStreak`, `lastCheckInDate`, `checkedDates`.
   - `users/{uid}/private/buyerFeedback` — Stores Buyer ratings & feedback entries (with Admin notification summary in `contactMessages`).
   - `users/{uid}/private/paymentTxns` — Persists `Paid`, `Pending`, `Failed`, `Expired`, `Cancelled`, `Refunded`, and `Reversed` payment records + `paymentSignature` HMAC hashes.
3. **Configurable Task Fields (`tasks/{taskId}`):**
   - Added optional `actionUrl`, `proofLabel`, and `requiresScreenshot` on `TaskDefinition`, and optional `taskId` on `TaskSubmission` for conflict-free multi-survey tracking.

---

## FamPay / FamApp Payment & Receipt Verification Notes
- **Fixed Reversals & Failures:** `server/parser.mjs` (`parseFamEvent`) now classifies `CREDIT`, `REVERSAL`, and `FAILED` alerts instead of dropping reversed/refunded notifications silently. Reversals transition matching orders to `REVERSED` and log reversal receipts.
- **Fixed Restart Receipt 404s:** `GET /api/orders/:orderId/receipt` returns structured receipt payloads and performs cryptographic HMAC verification (`verifyPaymentReceiptSignature`) so valid receipts backed by Firestore records still verify cleanly even after ephemeral Render restarts (while rejecting tampered/unsigned payloads with `404`).
- **Remaining Operational Assumption:** Live bank/FamApp end-to-end auto-credit depends on a Render Persistent Disk mounted at `/var/data` (recommended) plus valid `GMAIL_APP_PASSWORD` or live Android Notification Listener webhooks on the production host. Our automated tests verify the complete HTTP lifecycle cleanly against the Express gateway in isolated local storage.

---

## Spin & Win, Anti-Abuse Fairness & Biometric Privacy
- **Spin Rules:** 3 Free Spins + 1 extra spin per `Credited` valid referral; rewards stay in Pending Spin Pool until reaching **₹100** AND **20 valid referrals**.
- **Anti-Abuse Fairness:** Shared IP or single device identifier triggers `REVIEW_REQUIRED` only (never auto-blocking legitimate hostel/campus/family users) and exposes a **Submit Appeal** workflow (`POST /api/spin/appeal`) resolved in Admin (`POST /api/admin/spin/appeals/:id/resolve`). Only repeated multi-signal collisions or biometric duplicate matches pause collection (`HOLD_PENDING_APPEAL`) pending appeal review.
- **Biometric Privacy:** Opt-in consent (`BiometricConsentBanner`) with purpose disclosure, max 90-day retention after account closure/deletion request, and manual identity review alternative are required before facial capture.
