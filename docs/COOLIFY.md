# Coolify

Two separate topics:

1. **Deploy System Guardian on Coolify** (Guardian as a Coolify application)
2. **Monitor a Coolify host** (optional stack check + API redeploy)

For generic Compose/VPS deploy, see [DEPLOY.md](./DEPLOY.md).

---

## A) Deploy Guardian on Coolify

### Services

1. **PostgreSQL** – database `system_guardian` (Coolify DB resource or external)
2. **System Guardian** – deploy this repo (Dockerfile)

### Environment

Copy from `.env.example`. **Required in production:**

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Postgres |
| `CRON_SECRET` | Cron routes (`Authorization: Bearer …`) |
| `AUTH_SECRET` | Session + DB secret encryption (min. 16 chars; prefer 32+) |
| `AUTH_USERNAME` + `AUTH_PASSWORD` | Dashboard login (or `AUTH_USERS`) |
| `API_SECRET` | `GET /api/status` und Admin-API `/api/v1/*` |
| `CHECK_MODE=ssh` | Live checks |
| `APP_URL` | Links in notifications |

SSH targets are **not** configured via `SSH_HOST` ENV. Add servers in **Settings → Server** (credentials encrypted in DB).

Production fails closed without `AUTH_SECRET`. Login is password plus mandatory TOTP.

### Auth

- **UI**: login at `/login`, session cookie
- **Cron**: `Authorization: Bearer <CRON_SECRET>`
- **API**: `Authorization: Bearer <API_SECRET>` → `GET /api/status` und `GET /api/v1/*`

```bash
curl -H "Authorization: Bearer YOUR_API_SECRET" https://your-app/api/status
```

### Scheduled tasks (Coolify)

| Schedule | URL | Header |
|----------|-----|--------|
| `*/15 * * * *` | `https://your-app/api/cron/server` | `Authorization: Bearer <CRON_SECRET>` |
| `0 * * * *` | `https://your-app/api/cron/security` | same |
| `0 9 * * *` | `https://your-app/api/cron/daily-report` | same |

### Network

Prefer **internal URL** or VPN; do not expose publicly without auth. Traefik: optional IP allowlist.

### K.I.B.O. HUD + OpenClaw (optional)

`/hud` reads Guardian without extra env. Chat, sessions, and agents need Cloudflare Access plus an internal Gateway URL. Keep OpenClaw port `18789` unpublished on the host.

| Variable | Purpose |
|----------|---------|
| `CF_ACCESS_TEAM_DOMAIN` | Access team host, e.g. `your-team.cloudflareaccess.com` |
| `CF_ACCESS_AUD` | Application Audience of the Access app that sits in front of Guardian `/hud` |
| `OPENCLAW_GATEWAY_URL` | Internal Gateway URL on the shared Docker network, e.g. `http://openclaw-<uuid>:18789` |
| `OPENCLAW_GATEWAY_ORIGIN` | Public Guardian origin, e.g. `https://guardian.example` |
| `APP_URL` | Same public origin; used when `OPENCLAW_GATEWAY_ORIGIN` is unset |

Setup:

1. Deploy this branch so `/hud` exists on the Guardian container.
2. Attach the Guardian container to the OpenClaw Docker network. Keep `18789` unpublished.
3. In OpenClaw `gateway.trustedProxies`, add the Guardian container IP on that network. Keep the existing tunnel/proxy IP.
4. In OpenClaw `gateway.controlUi.allowedOrigins`, add the Guardian origin.
5. Put Cloudflare Access in front of Guardian `/hud`, `/api/hud/*`, and `/jarvis-hud/*`. Leave `/api/cron/*`, `/api/health`, `/api/v1/*`, and `/api/agent/*` reachable for machines.
6. Set the env vars above and restart Guardian.

Guardian forwards the verified Access person (`cf-access-authenticated-user-email` + `cf-access-jwt-assertion`). It does not use a shared OpenClaw admin token. Local `localhost` has no Access headers, so chat stays closed there.

Current Kawai layout: Guardian is on the `coolify` network, OpenClaw on its own service network, Gateway bind `lan`, trusted proxy currently the Coolify proxy on that OpenClaw network.

---

## B) Monitor a Coolify stack (optional)

On any monitored Linux host:

- If containers named `coolify*` are present **or** Coolify API URL+token are set under **Settings → Server**, the `coolify` module checks the core stack (`coolify`, `coolify-db`, `coolify-redis`, `coolify-proxy`; realtime/sentinel optional).
- If neither is present, the module is **skipped** (healthy, no alerts) — suitable for non-Coolify servers.
- **Force-Rebuild** on `/docker` needs Coolify API credentials + resource UUID.

Backup paths are optional; for Coolify installs you may set e.g. `/data/coolify/backups` under Server → Backup.
