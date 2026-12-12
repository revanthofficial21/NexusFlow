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

One service, because the image already serves both halves:

```json
{
  "services": { "app": { "root": ".", "runtime": "container" } },
  "rewrites": [{ "source": "/(.*)", "destination": { "service": "app" } }]
}
```

`app` builds the repository's `Dockerfile`: the client is compiled and the API serves it,
so `/api/*`, `/socket.io/*` and every client route arrive at the same process. There is no
path prefix to reconcile and no CORS to configure - the browser is always on the origin it
calls.

The container is **internal by default**; the catch-all rewrite is what makes it public.

### Environment variables

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | your Atlas connection string (allow Vercel's egress IPs, or `0.0.0.0/0` for a demo) |
| `CLIENT_ORIGIN` | the project's public URL |
| `INGEST_API_KEY` | a secret, or writes are open |

`VITE_API_URL` must stay **unset**: a production build with no value calls its own origin
(see `client/src/services/apiBase.js`). Setting it to a URL would send the browser
straight at the API and reintroduce CORS.

### If the deployment answers 500 on every route

The server exits when it cannot reach MongoDB in development, and on a container platform
that becomes a restart loop with an opaque 500 for every request. Since the deployment
fix, `NODE_ENV=production` starts degraded instead: the process stays up, `/` serves the
client, and `/api/health` answers 503 with `"database":"disconnected"`.

So a 503 on `/api/health` now means "the app is fine, the database string is not". Check,
in order:

1. `MONGODB_URI` is set on the project, and the value is the Atlas string with the
   password already substituted.
2. The cluster's IP allowlist includes Vercel. Vercel has no fixed egress IPs on most
   plans, so a demo needs `0.0.0.0/0`; a production setup should use a proxy or a
   dedicated egress.
3. The database user exists and has read/write on that database name.

### Asking the deployment what is wrong

`/api/health` answers 503 while the database is unreachable, and when it does it says
why - the target it was given, with credentials removed, and the driver's own message:

```json
{
  "success": false,
  "status": "degraded",
  "database": "disconnected",
  "databaseDetail": {
    "target": "cluster0.ab12cd.mongodb.net / nexusflow (from environment)",
    "lastError": "querySrv ENOTFOUND _mongodb._tcp.cluster0.ab12cd.mongodb.net"
  }
}
```

`databaseDetail` appears only when something is wrong, so a healthy response keeps the
shape monitoring already keys on. No credentials are ever included.

### Reading the connection error

The boot log now prints the target with the credentials removed, so the first question -
did the variable arrive, and where does it point - is answered before any error:

```
  mongo: cluster0.ab12cd.mongodb.net / nexusflow (from environment)
Database startup failed: MongoDB connection failed: <driver message>
```

| Driver message | What it means | Fix |
| --- | --- | --- |
| `MONGODB_URI is not set` | the variable did not reach the process | add it to the project, then **redeploy** - env changes apply to new deployments only |
| `querySrv ENOTFOUND _mongodb._tcp.<host>` | the cluster hostname does not resolve | wrong cluster name, or the cluster is deleted/paused; copy the string from Atlas again |
| `Could not connect to any servers … IP that isn't whitelisted` | Atlas refused the connection | add the caller's IPs to Network Access; Vercel has no fixed egress IPs on most plans, so a demo needs `0.0.0.0/0` |
| `bad auth : authentication failed` | user or password wrong | check the user exists and the password is substituted, not the `<password>` placeholder |
| `ENOTFOUND` / `ECONNREFUSED` on a `127.0.0.1` host | the string points at a local database that is not in the container | use the Atlas string |

A password containing `@`, `#`, `%`, `/` or `:` must be URL-encoded in the string, or the
driver parses the credentials wrongly and reports an auth failure that looks like a wrong
password.

### A note on `/api/health` detail

While the database is down, `/api/health` includes the host and database name it was
given, so a broken deployment explains itself. Those are not secrets, but they are
information about your infrastructure on a public endpoint. Once a deployment is stable,
either point the platform's health check at `/api/health` and stop sharing the URL, or
front the API with something that does not expose it.

### Live updates

Socket.IO needs a long-lived connection. A container service runs a real process, so
WebSockets are expected to work - but confirm it on your plan before relying on the live
chart. If they do not, the REST screens are unaffected: the chart and alert feed simply
show what they loaded first.

### Bindings

A binding injects another service's internal URL into the calling service at runtime. With
a single service there is nothing to bind, so none is declared.

When a second service exists - a scheduled worker, say - it is declared and bound like
this, on the service that *calls* it:

```json
"services": {
  "app": {
    "root": ".",
    "runtime": "container",
    "bindings": [
      { "type": "service", "service": "worker", "format": "url", "env": "WORKER_URL" }
    ]
  },
  "worker": { "root": "worker", "runtime": "container" }
}
```

Vercel then injects `WORKER_URL` into the app's runtime, and the app reads it with
`process.env.WORKER_URL`. The binding does not make `worker` public. Bindings resolve at
runtime only - not during a build, which is why a static client cannot use one.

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
