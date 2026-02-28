/**
 * History Collector Service — BTC 5m trade history for hot wallet study model.
 *
 * 1. Fetch last 2000 BTC 5-minute market_ids from Gamma API (paginated).
 * 2. Save market ID list to market-ids.json.
 * 3. For each market, fetch full trade history from Data API (trades?market=CONDITION_ID&limit=5000).
 * 4. Insert raw_trades into DB (dedup by trade_id). Same schema as data-collector.
 *
 * Run once for backfill or on a schedule. No live streaming.
 */

import { writeFileSync } from "fs";
import { connectDb, ensureIndexes } from "@kig/polymarket-db";
import { COLL, type RawTradeDoc } from "@kig/polymarket-db";
import {
  fetchLastBtc5mMarkets,
  fetchMarketTrades,
  type Btc5mMarket,
  type DataApiTrade,
} from "./api.js";

const MARKETS_TO_FETCH = 2000;
const DELAY_BETWEEN_REQUESTS_MS = 200;
/** JSON file to write market ID list after fetch (relative to cwd). */
const MARKET_IDS_JSON_FILE = "market-ids.json";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizeTimestamp(ts: number, fallback: string): string {
  if (ts !== ts || ts === 0) return fallback;
  const date = new Date(ts);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return fallback;
  return date.toISOString();
}

function tradeToDoc(
  t: DataApiTrade,
  conditionId: string,
  nowIso: string
): Omit<RawTradeDoc, "_id" | "inserted_at"> {
  const tsMs =
    t.timestamp != null
      ? t.timestamp < 1e12
        ? t.timestamp * 1000
        : t.timestamp
      : Date.now();
  const side = String(t.side ?? "").toUpperCase();
  const outcome = String(t.outcome ?? "").toUpperCase();
  const outcomeSide: "UP" | "DOWN" =
    outcome === "YES"
      ? side === "BUY"
        ? "UP"
        : "DOWN"
      : side === "BUY"
        ? "DOWN"
        : "UP";
  const tradeId =
    `${t.transactionHash ?? ""}-${t.timestamp ?? ""}`.trim() ||
    `history-${conditionId}-${tsMs}-${Math.random().toString(36).slice(2, 9)}`;
  return {
    trade_id: tradeId,
    market_id: t.conditionId ?? conditionId,
    wallet_address: t.proxyWallet ?? "",
    side: outcomeSide,
    price: Number(t.price ?? 0),
    size: Number(t.size ?? 0),
    tx_hash: t.transactionHash ?? "",
    block_timestamp: normalizeTimestamp(tsMs, nowIso),
    api_received_timestamp: nowIso,
  };
}

async function insertRawTrade(
  doc: Omit<RawTradeDoc, "_id" | "inserted_at">
): Promise<boolean> {
  const db = await connectDb();
  const col = db.collection<RawTradeDoc>(COLL.raw_trades);
  const existing = await col.findOne({ trade_id: doc.trade_id });
  if (existing) {
    console.info("[DB] trade skip duplicate trade_id=%s market_id=%s", doc.trade_id, doc.market_id);
    return false;
  }
  await col.insertOne({
    ...doc,
    inserted_at: new Date().toISOString(),
  });
  console.info("[DB] trade inserted trade_id=%s market_id=%s side=%s price=%s size=%s wallet=%s", doc.trade_id, doc.market_id, doc.side, doc.price, doc.size, doc.wallet_address);
  return true;
}

async function runHistoryCollector(): Promise<void> {
  console.info("[run] connectDb...");
  await connectDb();
  console.info("[run] ensureIndexes...");
  await ensureIndexes();
  console.info("[run] MARKETS_TO_FETCH=%s DELAY_BETWEEN_REQUESTS_MS=%s", MARKETS_TO_FETCH, DELAY_BETWEEN_REQUESTS_MS);

  console.info("[run] Fetching last %s BTC 5m market IDs from Gamma...", MARKETS_TO_FETCH);
  const markets = await fetchLastBtc5mMarkets(MARKETS_TO_FETCH);
  console.info("[run] Got %s markets. Fetching trade history per market.", markets.length);

  const marketIdsPayload = {
    fetched_at: new Date().toISOString(),
    count: markets.length,
    market_ids: markets.map((m) => m.market_id),
  };
  writeFileSync(MARKET_IDS_JSON_FILE, JSON.stringify(marketIdsPayload, null, 2), "utf-8");
  console.info("[run] Saved market ID list to %s (%s ids)", MARKET_IDS_JSON_FILE, markets.length);

  if (markets.length > 0) {
    console.info("[run] first market_id=%s openMs=%s endMs=%s", markets[0].market_id, markets[0].openMs, markets[0].endMs);
    console.info("[run] last  market_id=%s openMs=%s endMs=%s", markets[markets.length - 1].market_id, markets[markets.length - 1].openMs, markets[markets.length - 1].endMs);
  }

  let totalInserted = 0;
  let totalSkipped = 0;
  const nowIso = new Date().toISOString();
  console.info("[run] nowIso=%s", nowIso);

  for (let i = 0; i < markets.length; i++) {
    const m = markets[i] as Btc5mMarket;
    console.info("[run] market [%s/%s] market_id=%s openMs=%s endMs=%s", i + 1, markets.length, m.market_id, m.openMs, m.endMs);
    let inserted = 0;
    try {
      for await (const t of fetchMarketTrades(
        m.market_id,
        m.tokenInfos,
        m.openMs,
        m.endMs
      )) {
        const doc = tradeToDoc(t, m.market_id, nowIso);
        const ok = await insertRawTrade(doc);
        if (ok) inserted++;
        else totalSkipped++;
        await sleep(0); // yield
      }
    } catch (err) {
      console.error("[run] Market %s trades error: %s", m.market_id, err);
    }
    totalInserted += inserted;
    console.info("[run] market [%s/%s] market_id=%s inserted=%s total_inserted=%s total_skipped=%s", i + 1, markets.length, m.market_id, inserted, totalInserted, totalSkipped);
    await sleep(DELAY_BETWEEN_REQUESTS_MS);
  }

  console.info("[run] Done. total_inserted=%s total_skipped_dupes=%s markets=%s", totalInserted, totalSkipped, markets.length);
}

runHistoryCollector().catch((e) => {
  console.error(e);
  process.exit(1);
});
