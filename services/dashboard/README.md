# Dashboard Service

HTTP dashboard that shows **current services running state** and **Wallet Engine hot wallets** for the current BTC 5m market.

## Endpoints

- **GET /** — Serves the static frontend (service status cards + hot wallets table).
- **GET /api/services/status** — Returns `[{ name, status: "up" | "down", lastCheck }]` by pinging each service’s `/health` endpoint.
- **GET /api/wallet-engine/hot-wallets** — Returns current market id, weighted direction score, and list of hot wallets (wallets that traded in the first 2 minutes of the current bar) with score, side, size, and direction contribution.

## Running

```bash
cd services/dashboard
npm install
npm run build
npm start
```

Default port: **4000**. Override with `PORT=4001 npm start`.

Open http://localhost:4000 in a browser.

## Service health URLs

The dashboard pings each long-running service at a configurable base URL. If the service has started its health server (see below), the dashboard will show it as **up** when the HTTP request to `{baseUrl}/health` returns 200.

| Service            | Default URL                 | Env override                          |
|--------------------|-----------------------------|---------------------------------------|
| data-collector     | http://localhost:3001       | DASHBOARD_DATA_COLLECTOR_URL          |
| data-processor     | http://localhost:3002       | DASHBOARD_DATA_PROCESSOR_URL          |
| feature-engine     | http://localhost:3003       | DASHBOARD_FEATURE_ENGINE_URL          |
| live-signal-engine | http://localhost:3004       | DASHBOARD_LIVE_SIGNAL_ENGINE_URL      |
| risk-engine        | http://localhost:3005       | DASHBOARD_RISK_ENGINE_URL             |
| execution-engine   | http://localhost:3006       | DASHBOARD_EXECUTION_ENGINE_URL        |
| monitoring-service | http://localhost:3007       | DASHBOARD_MONITORING_SERVICE_URL      |

## Enabling health in services

Each of the above services supports an optional **health server**. If the env var **HEALTH_PORT** is set for that process, it will listen on that port and respond to **GET /health** with `200` and JSON `{ ok: true, service: "<name>" }`.

Example (run each in its own terminal with a different port):

```bash
# Terminal 1
cd services/data-collector && HEALTH_PORT=3001 npm start

# Terminal 2
cd services/data-processor && HEALTH_PORT=3002 npm start

# Terminal 3
cd services/feature-engine && HEALTH_PORT=3003 npm start

# ... and so on for 3004–3007 for live-signal-engine, risk-engine, execution-engine, monitoring-service.
```

If **HEALTH_PORT** is not set, the health server is not started and the dashboard will show that service as **down** (unless you point the dashboard at a different URL where the service is actually running).

## Hot wallets

Hot wallets are wallets that have at least one trade in **clean_trades** for the **current** BTC 5-minute market, in the first 2 minutes (minute_bucket 0, 1, or 2). The dashboard resolves the current market via the Gamma API (same logic as the data-collector), then loads those trades and joins with wallet scores from **wallet_master** / **wallet_clusters**. The table shows per-wallet net direction contribution (score × side) and size. The **weighted_direction_score** at the top is the sum of (score × +1 for UP, −1 for DOWN) over all those trades.
