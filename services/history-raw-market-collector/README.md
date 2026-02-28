# History Raw Market Collector

Fetches **raw market metadata** for historical market IDs and writes them into `raw_markets` in the same format as the data-collector.

## Input

- **Market IDs**: Read from `../history-collector/market-ids.json` by default (array at `market_ids`).
- Override path with env: `MARKET_IDS_PATH=/path/to/market-ids.json`.

## Behavior

1. Load `market_ids` from the JSON file.
2. For each `market_id`, call CLOB API `GET https://clob.polymarket.com/markets/{conditionId}`.
3. Map the response to `RawMarketDoc` (same schema as data-collector):
   - `market_id`, `question`, `start_time`, `end_time`, `resolved`, `created_at`
   - `start_time` = `end_time` − 5 minutes (BTC 5m bar).
   - `resolved` = CLOB `closed` flag.
4. Upsert into MongoDB collection `raw_markets` (by `market_id`).

## Env

- `MONGODB_URI`: MongoDB connection string (optional; has default).
- `MARKET_IDS_PATH`: Path to `market-ids.json` (optional; defaults to `../history-collector/market-ids.json`).

## Run

```bash
cd services/history-raw-market-collector
npm install
npm run build
npm start
# or
npm run dev
```

## Output

- Upserts one document per market into `raw_markets`.
- Logs progress every 100 markets and a final summary (inserted / updated / skipped / failed).
