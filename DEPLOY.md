# Deployment

The project ships as one image: the client is built and then served by the API, so a
deployment is a single URL. That removes the two things that usually break a first
deploy - a client built against the wrong API URL, and CORS between two hosts.

## The quickest path

```bash
docker compose up --build
```

Then open `http://localhost:5000`. Compose starts MongoDB, waits for its health check,
and starts the app pointed at it.

Put some data in:

```bash
docker compose exec app node scripts/seedDemo.js
docker compose exec app node scripts/generateTelemetry.js
```

## Any platform that runs a container

Build the image and run it with these variables set:

| Variable | Required | What it does |
| --- | --- | --- |
| `MONGODB_URI` | **yes** | Connection string. Atlas works; add the platform's egress IPs to the Atlas allowlist. |
| `CLIENT_ORIGIN` | recommended | Comma-separated origins allowed to call the API. Set it to the public URL, e.g. `https://nexusflow.example.com`. Defaults to the Vite dev origins. |
| `INGEST_API_KEY` | **for anything public** | When set, writes require `x-api-key`. Empty means anyone who finds the URL can post telemetry. |
| `TRUST_PROXY` | behind a proxy | Set to `1` so `req.ip` is the client, not the load balancer. Leave unset if the API is exposed directly. |
| `PORT` | no | Defaults to `5000`. |
| `TELEMETRY_RETENTION_DAYS` | no | Defaults to `30`. |
| `ALERT_RETENTION_DAYS` | no | Defaults to `90`. |
| `INGEST_RATE_LIMIT` | no | Readings per device per window, default `600`. `0` disables. |

Everything else has a working default; the full list is in `server/.env.example`.

### Render, Railway, Fly, App Runner

1. Point the platform at this repository, **branch `main`**.
2. It will find the `Dockerfile`. Nothing else needs configuring.
3. Set `MONGODB_URI`, `CLIENT_ORIGIN` (your public URL) and `INGEST_API_KEY`.
4. Health check path: **`/api/health`** - it answers 503 until MongoDB is reachable, so a
   probe will not send traffic to an instance that cannot serve it.

### Separating the two halves

If you would rather host the client on a CDN and the API elsewhere:

- Build the client with `VITE_API_URL=https://api.example.com` (see
  `client/src/services/apiBase.js`).
- Set `CLIENT_ORIGIN=https://app.example.com` on the API. The same list is used for
  Socket.IO's CORS.
- The API no longer needs `CLIENT_DIST`.

## Vercel (services mode)

Two services, one domain:

| Service | Root | Public? | Serves |
| --- | --- | --- | --- |
| `client` | `client` | yes, via the catch-all | the Vite build (static) |
| `server` | `server` | only under `/api` and `/socket.io` | the Express API |

`/api/(.*)` and `/socket.io/(.*)` route to `server`; everything else falls through to
`client`. Because both live on the same domain, the browser's calls are same-origin, which
is what the client already does in a production build (`client/src/services/apiBase.js`
falls back to `""`, not to localhost).

**No bindings are needed.** A binding injects one service's internal URL into another
service at runtime; here nothing calls anything internally. The client is static - it is
built before any binding could resolve - and it reaches the API through the public
rewrites on its own origin.

### Environment variables to set in the Vercel project

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | your Atlas connection string (allow Vercel's egress IPs, or `0.0.0.0/0` for a demo) |
| `CLIENT_ORIGIN` | the project's public URL |
| `INGEST_API_KEY` | a secret, or writes are open |

`VITE_API_URL` must stay **unset**: an unset value means "same origin" in a production
build. Setting it to a URL would send the browser straight to the API and reintroduce
CORS.

### The one thing that will not work

Socket.IO needs a long-lived connection. Serverless functions do not hold WebSockets, so
on the default `express` framework the live chart and the alert feed fall back to their
first load - history, alerts and every REST screen keep working, but nothing streams.

If live updates matter, run `server` as a container instead:

```json
"server": { "root": "server", "runtime": "container" }
```

That reuses the existing `Dockerfile`'s runtime and keeps a persistent process. Verify
WebSocket support on your plan before relying on it.

## What the image does

- **Stage 1** installs the client, builds it with `VITE_API_URL=""` (an empty value means
  "same origin"), and produces `dist/`.
- **Stage 2** installs server dependencies with `--omit=dev`, copies the server and the
  built client, and runs `node src/index.js` as the unprivileged `node` user.
- A `HEALTHCHECK` polls `/api/health`; it reports `degraded` with a 503 while MongoDB is
  unreachable, and `healthy` with a 200 once it is connected.

## Things to know before you expose it

- **Reads are unauthenticated by design** - a dashboard should poll without a secret. If
  that is not acceptable, put the API behind a proxy that requires auth.
- **The rate limit is per process.** One instance is correct; several instances each
  enforce their own budget, so the effective limit multiplies. A shared store is the fix.
- **Retention is enforced by MongoDB** (TTL indexes), not by a job - nothing to schedule.
- **No migrations to run.** Collections and indexes are created on boot; a changed
  retention value recreates the index.
- **The image is stateless.** Nothing is written to disk, so it scales horizontally
  against the same database.

## Verifying a deployment

```bash
curl https://your-host/api/health          # 200, "status":"healthy"
curl https://your-host/                    # the app's HTML
curl -X POST https://your-host/api/telemetry/ingest \
  -H 'content-type: application/json' -H "x-api-key: $INGEST_API_KEY" \
  -d '{"deviceId":"turbine-01","deviceType":"turbine","temperature":91.2}'
```

Then open the app: the reading should appear on the dashboard within a second, and a
rule watching that device should alert.

## Rolling back

The image is the release. Tag what you deploy and redeploy the previous tag; there is no
schema state to unwind, because the collections are created idempotently on boot.
