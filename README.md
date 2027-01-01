# FlowDM

Private Instagram automations for one owner and two professional accounts. React, Vite, TypeScript, Tailwind, React Flow and Lucide on Cloudflare Workers Free, Static Assets and D1 Free. No custom domain or paid services. **Live sending defaults to off.**

## Windows setup (PowerShell, Node.js 24 LTS)

From the repository directory run

```powershell
npm.cmd ci
node secrets.mjs
npx.cmd wrangler d1 migrations apply flowdm --local
npm.cmd test
npm.cmd run dev
```

Save the generated owner password immediately. The script creates an ignored `.dev.vars` once. Keep the random password and token encryption key safe. The password is 256 random bits, so its SHA-256 digest is suitable for verification. Do not substitute a human password. Rotating OWNER_HASH revokes sessions. Losing TOKEN_KEY requires reconnecting accounts.

Open **http://localhost:8787** exactly. Use Sign in for local D1 or Explore demo for disposable sample data. Without OWNER_HASH only the isolated demo works. Rebuild after front-end edits. For fast UI-only development run `npx.cmd vite` and choose Explore demo. Never use real credentials on the UI-only server.

Optional Chromium check against the UI-only server in another PowerShell window

```powershell
$env:CHROME = "C:\Program Files\Google\Chrome\Application\chrome.exe"
node smoke.mjs
```

## Deploy on workers.dev

1. Use a free Cloudflare account. Run `npx.cmd wrangler login` then `npx.cmd wrangler d1 create flowdm`. Set the existing database_id in wrangler.jsonc to the returned UUID. Keep one DB binding. Pick an available Worker name if needed.
2. Set APP_URL to the exact HTTPS workers.dev origin without a trailing slash. Set IG_APP_ID to the Instagram app ID. Keep LIVE_SEND set to the string "false". Run the following commands.

```powershell
npm.cmd run build
npx.cmd wrangler d1 migrations apply flowdm --remote
npx.cmd wrangler deploy --dry-run
npx.cmd wrangler deploy
npx.cmd wrangler secret put OWNER_HASH
npx.cmd wrangler secret put TOKEN_KEY
npx.cmd wrangler secret put WEBHOOK_VERIFY
npx.cmd wrangler secret put IG_APP_SECRET
```

Enter the corresponding secret at each prompt. Use the hash from .dev.vars for OWNER_HASH and the Instagram app secret from Meta for IG_APP_SECRET. Local secrets are never uploaded by the build. Use separate keys for production where possible. Stay on Workers Free. Free quotas apply and exceeding them can stop execution. Remote deployment is optional for local simulation.

## Instagram Login

- In Meta for Developers configure Instagram API with Instagram Login for professional accounts. Register `APP_URL/api/callback` as the exact OAuth redirect and `APP_URL/webhook` as the webhook URL, substituting the HTTPS origin. Set the matching WEBHOOK_VERIFY token and subscribe to comments and messages.
- Request instagram_business_basic, instagram_business_manage_comments and instagram_business_manage_messages. Add the appropriate app roles/testers and accept invitations. Complete any required review before use outside authorized test roles.
- Sign in, select a slot, open Settings and connect. Repeat for the second account. Each slot stays bound to its original Instagram ID to isolate data. Refresh a valid token manually after 24 hours and before expiry. Reconnect if expired.
- **Before enabling sends**, verify the Graph version, scopes, payloads, [Instagram Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/), [private replies](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api/private-replies/) and [webhooks](https://developers.facebook.com/docs/instagram-platform/webhooks/) against current Meta documentation. The direct docs were inaccessible during development. v25.0 is a configurable starting point. Tests mock Meta. Confirm OAuth and signed events with both accounts while sending is off. Only after verification, explicitly change LIVE_SEND to "true" and redeploy to allow enabled flows to send.

## Behavior

- New automations start disabled. Select a step to edit it. Drag between dots to connect or use Add step on a terminal node. Conditions branch on text. Comma-separated keywords match case-insensitive substrings. Blank trigger text matches any text. Use the numeric media ID for a specific post or reel.
- Simulate previews the current draft without writes or outbound requests. Signed events use the newest matching enabled flow. With sending off they record contacts, triggers and planned steps only. Comment age checks require a read from Meta.
- One public and one private reply per comment within seven days. Incoming text DMs allow replies within 24 hours. A tracked HTTPS link counts as one message. There is a one-minute safety margin. Missing timestamps, expired credentials and failed checks stop sends. Local limits cap attempts at 10/min and 100/hour per account and 4/min per recipient. Meta limits may be lower.
- Events are claimed before execution to avoid duplicate sends. Failures may leave a partial run and are not automatically retried. Inspect Activity. Links expire after 30 days. Counts include redirects by link scanners. Dashboard dates use UTC. Lists show the latest 100 rows. CSV exports include all retained rows. Logs expire after 90 days. Contacts persist until removed from D1.
