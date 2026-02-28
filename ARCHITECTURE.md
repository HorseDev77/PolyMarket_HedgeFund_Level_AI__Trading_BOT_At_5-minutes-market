# Master System Specification — BTC 5-Min Polymarket Trading System

**Stack:** MongoDB | Backend/Live: TypeScript (Node.js) | ML/Training: Python  
**System type:** Production trading bot for Polymarket BTC 5-minute markets.

This document maps the master spec to code. Every architecture piece is listed with its location.

---

## 0. Global Design Principles

| Principle | Enforcement |
|-----------|-------------|
| Raw data must NEVER be modified | Only insert into `raw_*` collections; no updates/deletes on raw. |
| Research and live logic separated | Offline: Python (wallet-engine, feature builder, model-trainer). Live: TypeScript only. |
| All models versioned | `models_registry` collection; one active per model_type. |
| All features reproducible | `feature_version` on features and models; offline and live use same formulas. |
| All predictions logged | `live_predictions_log` for every prediction. |
| All wallet scores stored historically | `wallet_master` + `wallet_performance_rolling`; score_version tracked. |
| System restart-safe | No in-memory-only state required for safety; DB is source of truth. |
| Critical data missing → trading disabled | `TradingGate` in live-signal-engine checks BTC feed, wallet DB, model, MongoDB. |

---

## 1. High-Level Service Architecture

| Service | Language | Path | Role |
|---------|----------|------|------|
| data-collector | TypeScript | `services/data-collector/` | Polymarket API + BTC feed; raw insert only. |
| data-processor | TypeScript | `services/data-processor/` | raw → clean; minute bucket; validation. |
| wallet-engine | Python (offline) + TS (reader) | `services/wallet-engine/` | Daily scoring, decay, clustering; live reads wallet_master. |
| feature-engine | TypeScript (live) + Python (offline) | `services/feature-engine/` | market_features_minute2; same formulas both modes. |
| model-trainer | Python | `services/model-trainer/` | train_* scripts; write models_registry; .pkl + active flag. |
| model-registry | MongoDB | `packages/db/` schema + collections | models_registry collection; one active per type. |
| live-signal-engine | TypeScript | `services/live-signal-engine/` | Minute-2 loop; wallet + momentum + ensemble prob; &lt;300ms. |
| risk-engine | TypeScript | `services/risk-engine/` | Kelly, max position, daily loss, profit lock, volatility. |
| execution-engine | TypeScript | `services/execution-engine/` | Place/confirm order; retry; track position; log slippage. |
| monitoring-service | TypeScript | `services/monitoring-service/` | Edge, EV, drift, latency, alerts. |
| dashboard | TypeScript | `services/dashboard/` | Service status UI; pings health endpoints; hot wallets table. |

---

## 2. MongoDB Database Design

**Database name:** `polymarket_btc_bot`

**Shared package:** `packages/db/` — types, connection, indexes for all collections below.

| Collection | Purpose |
|------------|---------|
| raw_markets | Market metadata; append/upsert by market_id. |
| raw_trades | Append-only trades from Polymarket. |
| raw_btc_prices | 1s resolution BTC prices. |
| clean_trades | Validated, timestamp-aligned, minute_bucket. |
| wallet_master | One doc per wallet; scores, cluster_id, active. |
| wallet_performance_rolling | Rolling EV/Sharpe; decay_flag. |
| wallet_clusters | cluster_id → wallet_addresses, cluster_score. |
| market_features_minute2 | Feature store; feature_version; wallet + momentum features. |
| models_registry | model_name, version, type, metrics, file_path, active. |
| live_predictions_log | Every live prediction. |
| executed_trades | Filled trades; PnL, edge_at_entry. |

---

## 3–14. Service Details

See each service README and the spec sections:

- **3. Data Collector:** `services/data-collector/README.md` — Polymarket stream, BTC feed, no feature computation.
- **4. Data Processor:** `services/data-processor/README.md` — Runs every minute; raw → clean.
- **5. Wallet Engine:** `services/wallet-engine/README.md` — Python daily job; TS reader for live.
- **6. Feature Engine:** `services/feature-engine/README.md` — Offline (Python) + live (TS); feature_version match.
- **7. Model Trainer:** `services/model-trainer/README.md` — train_wallet, train_momentum, train_ensemble.
- **8. Live Signal Engine:** `services/live-signal-engine/README.md` — Minute-2; &lt;300ms; trading gate.
- **9. Risk Engine:** `services/risk-engine/README.md` — Kelly, caps, profit lock.
- **10. Execution Engine:** `services/execution-engine/README.md` — Orders, retry, slippage log.
- **11. Monitoring:** `services/monitoring-service/README.md` — Metrics, drift, alerts.
- **Dashboard:** `services/dashboard/README.md` — Web UI for service status (up/down via `/health`) and Wallet Engine hot wallets. Long-running services can set `HEALTH_PORT` to expose `GET /health` for the dashboard to ping.
- **12. Decay & Retrain:** Model trainer + monitoring; never retrain inside live loop.
- **13. Shadow Mode:** Run live-signal-engine without execution-engine; log theoretical PnL.
- **14. Failure Protection:** TradingGate disables trading if no BTC feed, no wallet DB, no model, or MongoDB down.

---

## Final System Flow

```
Collectors → Raw MongoDB → Data Processor → Clean DB
    → Wallet Engine (Python) → Feature Builder → Model Trainer → Model Registry
    → Live Signal Engine → Risk Engine → Execution → Monitoring → Decay Detection
```
