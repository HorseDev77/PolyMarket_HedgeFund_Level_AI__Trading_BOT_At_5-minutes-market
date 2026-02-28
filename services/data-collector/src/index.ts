/**
 * Data Collector Service (TypeScript).
 *
 * Responsibilities:
 * - Connect to Polymarket API; subscribe to BTC 5-min markets
 * - Stream trades; fetch market metadata; fetch historical trades (backfill)
 * - Fetch BTC 1s data from exchange API
 *
 * Rules: No feature computation. No model inference. Insert raw only.
 * Handles: reconnect, deduplication, timestamp normalization, error retry.
 */

import { connectDb, ensureIndexes } from "@kig/polymarket-db";
import {
  COLL,
  type RawMarketDoc,
  type RawTradeDoc,
  type RawBtcPriceDoc,
} from "@kig/polymarket-db";
import {
  fetchBtcMarkets,
  toRawMarketDoc,
  streamPolymarketTrades,
  buildMarketWindows,
  fetchMarketTradesFromDataApi,
  type TokenInfo,
  type PolymarketStreamState,
  type MarketWindow,
} from "./polymarket.js";
import { streamBtcPrices } from "./btc-feed.js";
import { startHealthServer } from "./health.js";

const RETRY_MS = 5000;
const BATCH_SIZE = 100;
/** How often to re-fetch BTC 5-min markets. Must be well under 2 min so we subscribe to new markets within the first-2-min window. */
const MARKET_REFRESH_MS = 30_000;

let polymarketTradeCount = 0;

async function insertRawTrade(doc: Omit<RawTradeDoc, "_id" | "inserted_at">): Promise<void> {
  const db = await connectDb();
  const col = db.collection<RawTradeDoc>(COLL.raw_trades);
  const existing = await col.findOne({ trade_id: doc.trade_id });
  if (existing) return; // deduplication
  const toInsert: Omit<RawTradeDoc, "_id"> = {
    ...doc,
    inserted_at: new Date().toISOString(),
  };
  await col.insertOne(toInsert);
  polymarketTradeCount += 1;
  console.info(
    `Trade saved #${polymarketTradeCount}: market_id=${doc.market_id} side=${doc.side} price=${doc.price} size=${doc.size}`
  );
}

async function insertRawMarket(doc: Omit<RawMarketDoc, "_id" | "created_at">): Promise<void> {
  const db = await connectDb();
  const col = db.collection<RawMarketDoc>(COLL.raw_markets);
  await col.updateOne(
    { market_id: doc.market_id },
    {
      $set: {
        ...doc,
        created_at: new Date().toISOString(),
      },
    },
    { upsert: true }
  );
}

async function insertRawBtcPrice(doc: Omit<RawBtcPriceDoc, "_id">): Promise<void> {
  const db = await connectDb();
  const col = db.collection<RawBtcPriceDoc>(COLL.raw_btc_prices);
  await col.updateOne(
    { timestamp: doc.timestamp },
    { $set: doc },
    { upsert: true }
  );
}

/** Normalize timestamp to ISO string. Returns fallback if value is invalid (avoids RangeError from Polymarket WS). */
function normalizeTimestamp(ts: Date | string | number, fallback?: string): string {
  const fallbackIso = fallback ?? new Date().toISOString();
  let date: Date;
  if (typeof ts === "number") {
    if (ts !== ts || ts === 0) return fallbackIso; // NaN or 0
    date = new Date(ts);
  } else if (typeof ts === "string") {
    if (!ts || ts.trim() === "") return fallbackIso;
    date = new Date(ts);
  } else {
    date = ts;
  }
  const ms = date.getTime();
  if (Number.isNaN(ms)) return fallbackIso;
  return date.toISOString();
}

/** Run Polymarket trade stream with reconnect. Reads current markets from stateRef (updated by refresh). */
async function runPolymarketStream(getState: () => PolymarketStreamState): Promise<never> {
  for (;;) {
    try {
      await streamPolymarketTrades(getState, insertRawTrade, normalizeTimestamp);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("No markets to subscribe")) {
        console.info("Waiting for current BTC 5m market… (refresh in 30s)");
      } else {
        console.error("Polymarket stream error:", err);
      }
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
  }
}

/** Run BTC price stream with reconnect. */
async function runBtcStream(): Promise<never> {
  for (;;) {
    try {
      await streamBtcPrices(insertRawBtcPrice);
    } catch (err) {
      console.error("BTC stream error:", err);
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
  }
}

/** Build stream state from parsed markets. */
function buildStreamState(markets: Awaited<ReturnType<typeof fetchBtcMarkets>>): PolymarketStreamState {
  const tokenInfoMap = new Map<string, TokenInfo>();
  const assetIds: string[] = [];
  for (const m of markets) {
    for (const [tokenId, info] of m.tokenInfos) {
      tokenInfoMap.set(tokenId, info);
      assetIds.push(tokenId);
    }
  }
  return {
    assetIds,
    tokenInfoMap,
    marketWindowMap: buildMarketWindows(markets),
  };
}

/**
 * Subscribe to Polymarket WS and BTC feed; insert raw trades, markets, and BTC prices.
 * Refreshes the list of BTC 5-min markets every MARKET_REFRESH_MS so new markets are
 * subscribed automatically. Reconnects on disconnect. Dedup by trade_id / upsert by market_id and timestamp.
 */
async function runCollector(): Promise<void> {
  startHealthServer("data-collector");
  await connectDb();
  await ensureIndexes();

  const stateRef: { current: PolymarketStreamState } = {
    current: { assetIds: [], tokenInfoMap: new Map(), marketWindowMap: new Map() },
  };

  /** Markets we've seen: marketId -> { window, tokenInfoMap }. After 2 min we fetch 2m trade history and remove. */
  const pendingBackfill = new Map<string, { window: MarketWindow; tokenInfoMap: Map<string, TokenInfo> }>();
  /** Last market id(s) we were subscribed to; used to log when we switch to next market. */
  let lastMarketIds: string[] = [];

  const refreshMarkets = async (): Promise<void> => {
    try {
      const markets = await fetchBtcMarkets();
      const newMarketIds = markets.map((m) => m.market_id);
      const switched =
        newMarketIds.length > 0 &&
        (lastMarketIds.length !== newMarketIds.length ||
          newMarketIds.some((id, i) => id !== lastMarketIds[i]));
      if (switched) {
        for (const marketId of newMarketIds) {
          console.info(`Switching to next market: ${marketId}`);
        }
        lastMarketIds = newMarketIds;
      }
      for (const m of markets) {
        await insertRawMarket(toRawMarketDoc(m));
      }
      stateRef.current = buildStreamState(markets);
      const now = Date.now();
      for (const m of markets) {
        const window = stateRef.current.marketWindowMap.get(m.market_id);
        if (window) pendingBackfill.set(m.market_id, { window, tokenInfoMap: m.tokenInfos });
      }
      for (const [marketId, { window, tokenInfoMap }] of pendingBackfill) {
        if (now <= window.windowEndMs) continue;
        pendingBackfill.delete(marketId);
        try {
          const count = await fetchMarketTradesFromDataApi(
            marketId,
            tokenInfoMap,
            window,
            insertRawTrade,
            normalizeTimestamp
          );
          console.info(`Trade history backfill: market_id=${marketId} total_saved=${count}`);
        } catch (err) {
          console.error("Trade history backfill error:", marketId, err);
        }
      }
      if (stateRef.current.assetIds.length > 0) {
        console.info(
          `Markets refreshed: ${stateRef.current.assetIds.length} asset(s) across ${markets.length} market(s).`
        );
      }
    } catch (err) {
      console.error("Market refresh error:", err);
    }
  };

  await refreshMarkets();

  if (stateRef.current.assetIds.length === 0) {
    console.warn("No BTC markets found; trade stream will subscribe when markets appear.");
  }

  setInterval(refreshMarkets, MARKET_REFRESH_MS);

  const getState = () => stateRef.current;
  await Promise.all([runPolymarketStream(getState), runBtcStream()]);
}

runCollector().catch((e) => {
  console.error(e);
  process.exit(1);
});

export { insertRawTrade, insertRawMarket, insertRawBtcPrice, normalizeTimestamp };
