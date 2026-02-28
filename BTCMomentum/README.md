# BTC 5-Minute Momentum Model

Predict **P(Continuation)** at the 5-minute close using data from minute 0–2 or 0–3. Output is **MomentumScore** ∈ [0, 1] for use in an ensemble (e.g. with WalletScore and MispricingScore).

## Goal

- **Target:** P(final 5-minute close direction | first 2–3 minutes behavior) — a micro continuation model.
- **Output:** MomentumScore = P(Continuation), single number in [0, 1].
- **Use in ensemble:**  
  `FinalProbability = w1×WalletScore + w2×MomentumScore + w3×MispricingScore`  
  Momentum acts as a reality filter on wallet flow.

## Feature Formulas (9 features)

All from market open t₀ to evaluation time t (e.g. 120–180 seconds). P(0) = open, P(t) = price at t.

| # | Feature | Formula |
|---|---------|--------|
| 1 | **R_0t** | (P(t) − P(0)) / P(0) |
| 2 | **Acceleration** | R_{t-60,t} − R_{0,t-60} |
| 3 | **Z-score** | R_0t / σ_{2min} (σ = std of 2-min returns, e.g. 30-day) |
| 4 | **PullbackRatio** | Pullback / Impulse (bull: impulse = High−P(0), pullback = High−P(t); bear: impulse = P(0)−Low, pullback = P(t)−Low) |
| 5 | **ClosePosition** | (P(t) − Low) / (High − Low) |
| 6 | **AggImbalance** | (AggBuyVol − AggSellVol) / (AggBuyVol + AggSellVol) |
| 7 | **VolRatio** | Volume_{0,t} / AvgVolume_same_window |
| 8 | **Efficiency** | \|P(t)−P(0)\| / Σ\|P(i)−P(i−1)\| |
| 9 | **Regime** | ShortTermVol / LongTermVol |

**Feature vector:** `[R_0t, Acceleration, Z, PullbackRatio, ClosePosition, AggImbalance, VolRatio, Efficiency, Regime]`

## Usage

```ts
import { computeMomentumScore, evaluateMomentumSignal } from "btcpricemodel";

// At time t (e.g. 150 seconds into the bar)
const { momentumScore, signal } = evaluateMomentumSignal(priceSeries, volumeSeries, tradeData, 150);
// momentumScore in [0, 1]; signal: "Strong Bullish Continuation" | "Strong Bearish Continuation" | "Neutral / No Edge"

// Or just the score for ensemble
const score = computeMomentumScore(priceSeries, volumeSeries, tradeData, historicalStats, 150);
// FinalProbability = 0.4 * score + 0.3 * walletScore + 0.3 * mispricingScore;
```

## Integration with Poly

- This package is **standalone**; no poly dependencies.
- Poly (or any client) provides price/volume/trade buffers and optional historical stats; this package returns MomentumScore and optional signal.
- Best practice: do not trade on momentum alone; combine with WalletScore and MispricingScore and apply an edge threshold.

## Backtest requirements

- Execution delay (features at t; order fills later).
- Slippage and spread.
- Rolling walk-forward (no future leakage).
- Regime segmentation (e.g. high/low vol).

## MongoDB: study data and prediction results

Study data and prediction results are stored in MongoDB with timestamps.

- **Database:** `btcmomentum` (set `MONGODB_URI` or default `mongodb://localhost:27017`).
- **Collections:**
  - **study_data** — per-bar snapshots: `barStartAt`, `market`, `evalTsec`, `priceSeries`, `volumeSeries`, `tradeData`, optional `features`, `createdAt`.
  - **prediction_results** — each prediction: `timestamp`, `market`, `barStartAt`, `evalTsec`, `momentumScore`, `signal`, optional `features`, `createdAt`.

```ts
import {
  connectDb,
  ensureIndexes,
  storeStudyData,
  storePredictionResult,
  evaluateAndStore,
  getHistoricalStats,
} from "btcpricemodel";

await connectDb();
await ensureIndexes();

// Option 1: store study data and prediction in one call (timestamp set to now)
const { momentumScore, signal } = await evaluateAndStore({
  barStartAt: new Date(),
  market: "btc",
  evalTsec: 150,
  priceSeries,
  volumeSeries,
  tradeData,
  historicalStats: getHistoricalStats(),
  storeStudy: true,
  storePrediction: true,
});

// Option 2: store only study data
await storeStudyData({ barStartAt, market, evalTsec, priceSeries, volumeSeries, tradeData, features });

// Option 3: store only prediction result (with timestamp)
await storePredictionResult({ market, barStartAt, evalTsec, momentumScore, signal, features });
```

## Setup and run

1. **Install and build**
   ```bash
   cd BTCMomentum
   npm install
   npm run build
   ```

2. **Start MongoDB** (for study data and prediction storage)
   ```bash
   docker run -d --name btcmomentum-mongo -p 27017:27017 mongo:7
   ```
   Or use an existing MongoDB and set `MONGODB_URI` (e.g. Atlas).

3. **Run**
   - **Tests:** `npm test`
   - **Backtest (synthetic):** `npm run backtest`
   - **Run once with MongoDB:** `npm start` or `npm run run`  
     Connects to Mongo, ensures indexes, runs one momentum evaluation, and stores study data + prediction result with timestamp.

## Scripts

- `npm run build` — compile TypeScript
- `npm test` — run tests
- `npm run backtest` — run backtest (synthetic data, walk-forward)
- `npm start` / `npm run run` — connect to MongoDB, store one study + prediction with timestamp
