# Data Collector Service (TypeScript)

- **Stack:** TypeScript (Node.js)
- **Role:** Ingest raw data only. No feature computation. No model inference.

## Polymarket references (official)

- **Docs:** [Polymarket Documentation](https://docs.polymarket.com/) — overview, concepts, API reference.
- **Fetching markets:** [Fetching Markets](https://docs.polymarket.com/market-data/fetching-markets) — by slug, by tags, or list with `active=true&closed=false`. Gamma API base: `https://gamma-api.polymarket.com` (e.g. `GET /events?slug_contains=...`).
- **CLOB client (SDK):** [Clients & SDKs](https://docs.polymarket.com/api-reference/clients-sdks) — `@polymarket/clob-client` (TypeScript). Public methods (no auth): `getMarket(conditionId)`, `getMarkets()`, `getLastTradePrice(tokenID)`, `getMarketTradesEvents(conditionID)`. Host `https://clob.polymarket.com`, chain ID `137`.
- **WebSocket:** [Market Channel](https://docs.polymarket.com/market-data/websocket/market-channel) — `wss://ws-subscriptions-clob.polymarket.com/ws/market`. Subscribe with `assets_ids` (token IDs), `type: "market"`, `custom_feature_enabled: true`. Events: `book`, `price_change`, `last_trade_price` (price, side, size, timestamp, asset_id, market). Send `PING` every 10s; dynamic subscribe/unsubscribe with `operation: "subscribe"|"unsubscribe"`.
- **Doc index:** [llms.txt](https://docs.polymarket.com/llms.txt) — full list of doc pages.

This service uses **Gamma** for discovery (GET /events/slug/… first, then slug_contains) and **@polymarket/clob-client** for CLOB: `getMarketTradesEvents(conditionID)` to backfill trades in the first-2-min window after each market refresh (inserts are deduped by `trade_id`).

## Responsibilities

- Connect to Polymarket API; subscribe to BTC 5-min markets
- Stream trades; fetch market metadata; fetch historical trades (backfill)
- Fetch BTC 1s data from exchange API

## First 2 minutes after market open

Only trades that occur **in the first 2 minutes after each market’s open** are written to `raw_trades`. This matches the live feature window (minute 0–2) used by the feature and signal engines.

- **Market open** = `end_time` of the market minus 5 minutes (start of the 5‑min bar).
- **Window** = `[open, open + 2 min)`.
- Implemented in `polymarket.ts`: `buildMarketWindows()`, `isInFirstTwoMinutes()`. Trades outside this window are dropped before `insertRawTrade`.

For rolling bars (new 5‑min markets over time), the collector uses the market set fetched at startup. If your deployment uses a single long-lived process, consider re-fetching markets periodically so new bars get fresh windows.

## Rules

- Insert raw only into `raw_markets`, `raw_trades`, `raw_btc_prices`
- Reconnect logic, deduplication (e.g. by `trade_id`), timestamp normalization, error retry

## Usage

```bash
npm run dev
# or
MONGODB_URI=mongodb://... npm start
```
