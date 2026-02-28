# Polymarket BTC 5-Minute Trading System

Production trading bot for **Polymarket BTC 5-minute markets**. The system ingests live and historical trade data, scores wallets, trains ML models, and trades when the predicted edge exceeds risk limits.

**Stack:** MongoDB | Backend/Live: TypeScript (Node.js) | ML/Training: Python

---

## What Is This Project?

- **Goal:** Trade Polymarket’s “BTC Up/Down in the next 5 minutes” markets with an edge by combining:
  - **Wallet flow:** Which addresses are trading in the first 2 minutes and how skilled they are (historical EV, Sharpe, timing).
  - **Momentum:** Price/volume behavior in the first 2 minutes (continuation model).
  - **Ensemble:** Wallet + momentum (and optional mispricing) combined into one probability; trade when model probability vs. market price implies edge.

- **Design principles:**
  - Raw data is **never modified** (append-only raw collections).
  - **Research (Python)** and **live (TypeScript)** are separated; models are trained offline and loaded at runtime.
  - All models and features are **versioned**; all live predictions are **logged**.
  - If critical data is missing (BTC feed, wallet DB, model, MongoDB), **trading is disabled** (TradingGate).

---

## How to Study ML

### Data

- **Raw:** `raw_markets`, `raw_trades`, `raw_btc_prices` — ingested by data-collector (live) and history-collector (backfill).
- **Clean:** `clean_trades` — minute buckets 0–5, aligned timestamps; built by data-processor.
- **Features:** `market_features_minute2` — wallet features + momentum features at minute 2; built by feature-engine (offline for history, live for trading).
- **Outcomes:** Resolved market outcome (UP/DOWN) comes from `raw_markets.outcome` (from CLOB tokens); used for labels in training.

### Model training (Python)

- **Location:** `services/model-trainer/`
- **Scripts:**
  - `train_wallet_model.py` — wallet-only model (features from wallet flow).
  - `train_momentum_model.py` — momentum-only model (price/volume features).
  - `train_ensemble_model.py` — combines wallet + momentum (and optionally mispricing).
- **Practice:** Time-based split, walk-forward validation, save `.pkl`, compute AUC/logloss, calibrate, write to `models_registry`, set one `active=true` per model type. **Never retrain inside the live engine.**

### Momentum model (BTCMomentum)

- **Location:** `BTCMomentum/` — standalone package.
- **Output:** P(Continuation) at 5-min close using minute 0–2 (or 0–3) data; used as MomentumScore in the ensemble.
- **Features:** e.g. return R_0t, acceleration, pullback ratio, volume z-score, close position ratio, volatility regime (see BTCMomentum/README.md).
- **Usage:** Backtest with execution delay, slippage, walk-forward; in production the live stack calls the same formulas via the feature-engine and model registry.

### Feature versioning

- Training and live must use the **same** `feature_version` and feature formulas (in `packages/db` and feature-engine). Model registry stores `feature_version` per model.

---

## How to Filter Wallets

### Wallet engine (daily job)

- **Location:** `services/wallet-engine/`
- **Run:** `python run_daily.py` (set `MONGODB_URI`). Typically run once per day (cron or scheduler).

**Steps:**

1. Load **clean_trades** and join with **raw_markets** for resolved **outcome** (0 = DOWN, 1 = UP).
2. Compute per-wallet performance: total trades, total profit, historical EV, historical Sharpe, avg entry minute, max drawdown.
3. **Score formula** (same in reader and dashboard):
   - `score = historical_ev * 0.4 + ((historical_sharpe + 2) / 4) * 0.25 + ((5 - avg_entry_minute) / 5) * 0.2 - min(1, max_drawdown) * 0.15`
   - Cluster members use **cluster_score**; others use the formula above (capped ≥ 0).
4. **Decay:** If rolling EV &lt; 0.5 × historical EV or negative over last N trades → set `active = false` (and/or decay_flag in rolling).
5. Write **wallet_master**, **wallet_performance_rolling**, **wallet_clusters** (clustering groups wallets; cluster gets one cluster_score).

### Live usage

- The **live-signal-engine** (and dashboard) only **read** wallet data: `wallet_master` + `wallet_clusters` via `loadWalletScoreLookup()` (or equivalent). No heavy computation in the live loop.
- **Hot wallets:** Wallets that traded in the **first 2 minutes** of the **current** BTC 5m market (minute_bucket 0, 1, 2). Dashboard shows these with score, side, size, and direction contribution; weighted direction score = sum of (score × +1 for UP, −1 for DOWN).

### Top wallets by score

- Dashboard exposes **top wallets by score** (all time) via `GET /api/wallet-engine/top-wallets?limit=100` — same score formula, sorted descending.

---

## How to Trade

### Pipeline (live)

1. **data-collector** — Streams Polymarket trades and BTC prices; writes **raw_trades** (first 2 minutes per market only), **raw_markets**, **raw_btc_prices**.
2. **data-processor** — Every minute: raw → **clean_trades** (minute_bucket, validation).
3. **feature-engine** — At **minute 2** for the active BTC 5m market: build **market_features_minute2** (wallet + momentum features) using same formulas as training.
4. **live-signal-engine** — At minute 2: load active models from **models_registry**; compute wallet_probability, momentum_probability, ensemble_probability; fetch Polymarket price → **market_probability**; compute **edge** = model_probability − market_probability. Must finish **&lt;300ms**.
5. **Trading gate:** If no BTC feed, no wallet DB, model not loaded, or MongoDB unreachable → **trading disabled** (no orders).
6. If |edge| &gt; threshold → pass to **risk-engine** (Kelly, max position, daily loss, profit lock, volatility).
7. **execution-engine** — Place order, confirm fill, handle partials, retry; log slippage. On failure → disable trading for that market.

### Shadow mode

- Run live-signal-engine **without** execution-engine to log theoretical PnL and tune thresholds without placing real orders.

---

## How to Get Profit

- **Executed trades:** Every filled trade is stored in **executed_trades** with `market_id`, `side`, `entry_price`, `exit_price`, `size`, `model_probability`, `market_probability`, `edge_at_entry`, **pnl**, `closed_at`.
- **Aggregate PnL:** Sum `executed_trades.pnl` over time or by market.
- **Wallet-level profit:** **wallet_master.total_profit** (from historical clean_trades + outcomes) is used for scoring and decay, not for live PnL attribution.
- **Monitoring:** The monitoring-service tracks average edge, live EV, prediction distribution, decay rate, latency, slippage, feature drift; alerts on edge collapse, model drift, data interruption, or excessive loss.

---

## Program Architecture

### High-level flow

```
Collectors → Raw MongoDB → Data Processor → Clean DB
    → Wallet Engine (Python daily) → Feature Builder → Model Trainer → Model Registry
    → Live Signal Engine → Risk Engine → Execution → Monitoring → Decay Detection
```

### Services

| Service | Language | Role |
|--------|----------|------|
| **data-collector** | TypeScript | Polymarket + BTC feed; raw insert only. First-2-min window per market. |
| **data-processor** | TypeScript | raw → clean_trades every minute; minute_bucket, validation. |
| **wallet-engine** | Python (daily) + TS (reader) | Daily: scores, decay, clusters → wallet_master, wallet_performance_rolling, wallet_clusters. Live: read-only. |
| **feature-engine** | TypeScript (live) + Python (offline) | market_features_minute2; same formulas for training and live. |
| **model-trainer** | Python | train_wallet, train_momentum, train_ensemble; write models_registry, .pkl. |
| **live-signal-engine** | TypeScript | Minute-2 loop; wallet + momentum + ensemble prob; edge; &lt;300ms; TradingGate. |
| **risk-engine** | TypeScript | Kelly, max position, daily loss, profit lock, volatility. |
| **execution-engine** | TypeScript | Place/confirm order; retry; position; slippage log. |
| **monitoring-service** | TypeScript | Edge, EV, drift, latency, alerts. |
| **dashboard** | TypeScript | Service status (health), hot wallets, top wallets by score. |
| **history-collector** | TypeScript | Backfill raw_trades for last N BTC 5m markets (Gamma + Data API). |
| **history-raw-market-collector** | TypeScript | Backfill raw_markets from market IDs (e.g. from history-collector). |

### Shared package

- **packages/db** — MongoDB connection, schema (all collection types), indexes, model registry reader. Database name: `polymarket_btc_bot`.

### Repo layout

| Path | Purpose |
|-----|---------|
| **ARCHITECTURE.md** | Master system spec → code mapping |
| **packages/db** | Shared DB schema, COLL, indexes |
| **services/* ** | Services above |
| **BTCMomentum/** | BTC 5-min momentum model (P(Continuation)) |

---

## System Management

### PM2 (from repo root)

- **Start:** `pm2 start ecosystem.config.cjs` or `npm run pm2:start`
- **Stop:** `npm run pm2:stop` (stops data-collector, data-processor, wallet-engine, feature-engine, dashboard)
- **Restart:** `pm2 restart ecosystem.config.cjs` or `npm run pm2:restart`
- **Status:** `pm2 list` or `npm run pm2:status`
- **Logs:** `pm2 logs` or `npm run pm2:logs`

### Apps in ecosystem.config.cjs

- **data-collector** — tsx `src/index.ts`
- **data-processor** — tsx `src/index.ts`
- **wallet-engine** — tsx `src/run-daily.ts`
- **feature-engine** — tsx `src/run.ts`
- **dashboard** — node `dist/server.js` (PORT=4000)

Other services (model-trainer, live-signal-engine, risk-engine, execution-engine, monitoring-service, history-collector, history-raw-market-collector) are run separately or on schedule (cron, manual, or add to PM2 as needed).

### Dashboard

- **URL:** http://localhost:4000 (after `cd services/dashboard && npm run build && npm start`, or PM2).
- **Features:** Service status (pings each service’s `/health`), current hot wallets for the active BTC 5m market, top wallets by score; wallet addresses are click-to-copy with toast.
- **Health:** Set **HEALTH_PORT** in each service (e.g. 3001–3007) so the dashboard can show up/down. Each service exposes `GET /health` when HEALTH_PORT is set.

### Dependencies

From repo root:

```bash
npm run install:all
```

Or install in `packages/db` (and build) and in each service under `services/`.

### Environment

- **MONGODB_URI** — MongoDB connection string (default `mongodb://localhost:27017`). Used by packages/db and all services that touch the DB.

---

## Database Structure

**Database:** `polymarket_btc_bot` (see `packages/db/src/schema.ts` and `packages/db/src/indexes.ts`).

| Collection | Purpose | Key fields |
|------------|---------|------------|
| **raw_markets** | Market metadata; upsert by market_id | market_id, question, start_time, end_time, resolved, outcome (0/1) |
| **raw_trades** | Append-only Polymarket trades | trade_id, market_id, wallet_address, side, price, size, block_timestamp |
| **raw_btc_prices** | 1s BTC prices | timestamp, bid, ask, mid, volume |
| **clean_trades** | Validated, aligned; minute 0–5 | market_id, wallet_address, side, price, size, minute_bucket, timestamp_aligned |
| **wallet_master** | One doc per wallet | wallet_address, total_trades, total_profit, historical_ev, historical_sharpe, avg_entry_minute, max_drawdown, cluster_id, active, score_version |
| **wallet_performance_rolling** | Rolling metrics; decay | wallet_address, rolling_ev, rolling_sharpe, decay_flag |
| **wallet_clusters** | Cluster → wallets and score | cluster_id, wallet_addresses[], cluster_score |
| **market_features_minute2** | Feature store at minute 2 | market_id, feature_version, wallet_features, momentum_features, final_outcome, generated_at |
| **models_registry** | Trained models; one active per type | model_name, model_version, model_type (wallet\|momentum\|ensemble), metrics (auc, logloss), file_path, active |
| **live_predictions_log** | Every live prediction | market_id, timestamp, wallet_probability, momentum_probability, ensemble_probability, market_probability, edge, position_size, decision (TRADE\|SKIP) |
| **executed_trades** | Filled trades; PnL | market_id, side, entry_price, exit_price, size, model_probability, market_probability, edge_at_entry, pnl, closed_at |

Raw collections (**raw_markets**, **raw_trades**, **raw_btc_prices**) are append-only or upsert-by-id; never overwrite history. Clean and derived data are built by the data-processor, wallet-engine, and feature-engine.

---

## Quick start

1. Set `MONGODB_URI` (or use default `mongodb://localhost:27017`).
2. Install: `npm run install:all` (from repo root).
3. Run with PM2: `pm2 start ecosystem.config.cjs` then `pm2 list` / `pm2 logs`.
4. Optional: run wallet-engine daily (`python services/wallet-engine/run_daily.py`), train models (model-trainer), then run live-signal-engine, risk-engine, execution-engine with HEALTH_PORT set so the dashboard shows status.

For full spec and code mapping, see **ARCHITECTURE.md** and each service’s README under `services/*/README.md`.
