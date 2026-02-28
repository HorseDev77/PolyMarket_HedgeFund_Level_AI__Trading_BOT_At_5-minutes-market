# History Collector

**Purpose:** Backfill trade history for BTC 5-minute markets to provide study data for the hot wallet model.

**Flow:**
1. Fetch the **last 2000** BTC 5m market IDs from Gamma API (`/events?slug_contains=btc-updown-5m&order=end_date&ascending=false`, paginated).
2. For each market, fetch full trade history from Data API:  
   `GET https://data-api.polymarket.com/trades?market=CONDITION_ID&limit=5000` (with offset pagination).
3. Insert into `raw_trades` (same DB as data-collector). Deduplication by `trade_id`.

**Run:**
- `npm run dev` — run with tsx
- `npm run build && npm start` — production

**Config:** Uses same MongoDB as other services (`MONGODB_URI` or default in `@kig/polymarket-db`). No live streaming; run once for backfill or on a schedule.
