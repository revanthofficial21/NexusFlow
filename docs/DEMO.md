# Demo runbook

For the final review: what to start, what to click, and what each screen proves.
Fifteen minutes end to end, with two terminals.

## Before the room fills

```powershell
cd NexusFlow\server
copy .env.example .env          # then set MONGODB_URI
npm install
npm run dev                     # leave running

cd NexusFlow\client
npm install
npm run dev                     # leave running
```

Check both are up: the server prints `env: ...\server\.env`, `MongoDB connected
successfully!` and the port; the browser tab loads at `http://localhost:5173`.

If MongoDB is unreachable the server exits within five seconds and says so - that is
deliberate, not a crash.

## 1. Start the data (30 seconds)

```powershell
cd NexusFlow\server
npm run seed     # creates the Turbine Temperature Monitoring rule
npm run gen      # readings at 5/sec, ~2% chance of a spike
```

`seed` builds sensor → moving average (3) → threshold (>85 °C) → SMS, and it starts
running. `gen` posts readings as a real sensor would. If the server is not up, `gen`
stops after five failed batches and says so, rather than printing forever.

**Say:** the generator is a stand-in for hardware - the ingest API is the real
interface, and any device that POSTs the same shape works.

## 2. The rule canvas - **Rule builder**

- Four nodes, wired; the wire glows when data crosses it.
- **Execute Pipeline** with `Test readings` set to `90, 100, 110, 120` - the results
  panel shows the average and which values crossed the threshold. This is a dry run:
  no SMS, no webhook, nothing leaves the process.
- Unplug a node (delete a connection): it turns amber with a `!` badge before you save.
  That is the validator's rules, mirrored in the browser.

**Say:** the graph is validated on the server too - the canvas warning is a courtesy,
the API is the gate.

## 3. Alerts - **Alerts** and the sidebar panel

Spikes above 85 °C produce alerts. The sidebar shows the newest; the Alerts view has
All / Unacknowledged / Acknowledged and a per-rule filter, and each row can be
acknowledged.

Alerts can also be filtered by severity and searched by rule, message, device or value.

**Say:** one alert per rule per 30 seconds by default (`ALERT_COOLDOWN_MS`); the rest
are counted as suppressed rather than lost, and the count is on the pipeline bar.

## 4. Devices - **Devices**

Online/offline, reading counts, last seen, and the registry: rename `turbine-01` to
something a human reads, and the name appears everywhere - the chart picker, the cards,
the comparison view.

The table is searchable, filterable by online state, sortable, and carries each device's
uptime; selecting a row opens a details panel.

**Say:** telemetry carries only an id; the registry is where a name lives, and renaming
never touches history.

## 5. Insights - **Insights**

- **Data quality**: completeness per device. A temperature-only device reads 100%,
  because it is complete for what it reports.
- **Anomalies**: readings beyond 2σ of that device's own baseline. Raise it to 3σ and
  watch the list shrink.
- **Missing data**: stop the generator for a few minutes, or set the expectation to
  1 minute while it runs, and the gaps table lists the silences - how long, and how
  many readings should have arrived.
- **Trends**: hourly or daily buckets, three metrics on one chart.

**Say:** the z-score is per device and per field - 92 °C is normal for a turbine and
alarming for a cold store. Fixed thresholds are what the rule engine already does.

## 6. Device health and comparison

**Dashboard** is the same device over time: pick 1 hour, 6 hours, 24 hours or a week,
and toggle which metrics the chart shows. The cards above it are the latest reading;
the chart is the window you asked for.

**Device health** lists every device with connectivity, latest readings and uptime,
searchable. **Compare devices** puts two side by side with the difference per metric,
underneath it the stored range for each - reading count, average and min–max for every
metric - and a chart with both devices on one axis, for whichever metric and window you
pick. The top row is the latest reading; the table is everything kept, which is
the difference between "what is it doing now" and "what has it been doing".

## 7. Prove the API is real (optional, 1 minute)

```powershell
curl http://localhost:5000/api/health
curl "http://localhost:5000/api/telemetry/quality"
curl "http://localhost:5000/api/telemetry/anomalies?threshold=2"
```

Or open `http://localhost:5000/api/telemetry/export?deviceId=turbine-01` in a browser -
it downloads a CSV of the readings.

## What to say about the engineering

- **The compiler is the interesting part.** A saved graph becomes RxJS: one observable
  per node, memoised, merged at fan-in. `POST /api/compiler/parse` returns the plan
  without running anything.
- **Two flows meet there:** the canvas produces rules, the sensors produce data, and
  the compiler is the only component that sees both.
- **Failure is designed, not discovered.** Mongo down → 503 in milliseconds. A failed
  webhook → three attempts with backoff, then a critical alert that names the attempt
  count. A 4xx is never retried.
- **Tests:** fifteen server scripts and nineteen client tests, plus a check that every
  endpoint the client calls exists on the server - added after one shipped that didn't.

## Known limits, stated plainly

- **SMS is mocked.** `SMS_PROVIDER=log` records the message instead of sending it;
  `fail` simulates an outage. The interface is one function, so a real provider drops in.
- **The generator is not hardware.** It is a sine wave with noise and spikes.
- **No authentication on reads.** Writes can be locked with `INGEST_API_KEY`; the
  read endpoints are open so a dashboard can poll without the secret.
- **No multi-tenant isolation.** One database, one team.
- **`$top` needs MongoDB 5.2+** for the device-status rollup.
