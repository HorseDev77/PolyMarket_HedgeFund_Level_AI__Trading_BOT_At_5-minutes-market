/**
 * Data Processor Service (TypeScript).
 *
 * Runs every minute.
 * Tasks: raw_trades → clean_trades; align timestamps; assign minute_bucket;
 * validate trade fields; mark resolved markets; update final outcomes.
 */

import {
  connectDb,
  ensureIndexes,
  COLL,
  type RawTradeDoc,
  type CleanTradeDoc,
  type RawMarketDoc,
} from "@kig/polymarket-db";
import { startHealthServer } from "./health.js";

const RUN_INTERVAL_MS = 60_000;

function alignTimestamp(blockTs: Date | string): Date {
  const d = typeof blockTs === "string" ? new Date(blockTs) : blockTs;
  return d;
}

/** Minute within 5-min bar (0..4 or 0..5 depending on bar boundaries). */
function minuteBucket(barStart: Date, tradeTime: Date): number {
  const sec = (tradeTime.getTime() - barStart.getTime()) / 1000;
  return Math.min(5, Math.max(0, Math.floor(sec / 60)));
}

/** Validate raw trade fields. Returns null if invalid (trade is skipped). */
function validateTrade(raw: RawTradeDoc): string | null {
  if (!raw.trade_id || typeof raw.trade_id !== "string" || !raw.trade_id.trim()) {
    return "missing or invalid trade_id";
  }
  if (!raw.market_id || typeof raw.market_id !== "string" || !raw.market_id.trim()) {
    return "missing or invalid market_id";
  }
  if (!raw.wallet_address || typeof raw.wallet_address !== "string" || !raw.wallet_address.trim()) {
    return "missing or invalid wallet_address";
  }
  if (raw.side !== "UP" && raw.side !== "DOWN") {
    return "invalid side";
  }
  if (typeof raw.price !== "number" || !Number.isFinite(raw.price) || raw.price <= 0 || raw.price > 1) {
    return "price must be a number in (0, 1]";
  }
  if (typeof raw.size !== "number" || !Number.isFinite(raw.size) || raw.size <= 0) {
    return "size must be a positive number";
  }
  const blockTs = typeof raw.block_timestamp === "string" ? new Date(raw.block_timestamp) : raw.block_timestamp;
  if (!(blockTs instanceof Date) || isNaN(blockTs.getTime())) {
    return "invalid block_timestamp";
  }
  return null;
}

async function processRawToClean(): Promise<void> {
  const db = await connectDb();
  const rawCol = db.collection<RawTradeDoc>(COLL.raw_trades);
  const cleanCol = db.collection<CleanTradeDoc>(COLL.clean_trades);
  const marketsCol = db.collection<RawMarketDoc>(COLL.raw_markets);

  // Get markets to know bar boundaries (simplified: use end_time - 5min as bar start)
  const processedIds = new Set(
    await cleanCol.distinct("source_trade_id", { source_trade_id: { $exists: true } })
  );
  const cursor = rawCol.find(
    {},
    { sort: { inserted_at: 1 }, batchSize: 500 }
  );
  for await (const raw of cursor) {
    if (processedIds.has(raw.trade_id)) continue;
    processedIds.add(raw.trade_id);

    const validationError = validateTrade(raw);
    if (validationError) {
      console.warn(`[data-processor] Skipping invalid trade ${raw.trade_id}: ${validationError}`);
      continue;
    }

    const market = await marketsCol.findOne({ market_id: raw.market_id });
    const barStart = market?.end_time
      ? new Date(new Date(market.end_time as string).getTime() - 5 * 60 * 1000)
      : new Date(raw.block_timestamp as string);

    const tsAligned = alignTimestamp(raw.block_timestamp);
    const bucket = minuteBucket(barStart, tsAligned);

    const clean: Omit<CleanTradeDoc, "_id"> = {
      market_id: raw.market_id,
      wallet_address: raw.wallet_address,
      side: raw.side,
      price: raw.price,
      size: raw.size,
      timestamp_aligned: tsAligned.toISOString(),
      minute_bucket: bucket,
      source_trade_id: raw.trade_id,
    };
    await cleanCol.insertOne(clean);
  }
}

/**
 * Mark markets as resolved when end_time has passed. If raw_markets already
 * have outcome set (e.g. from data-collector), keep it; otherwise leave outcome unset.
 * Uses $expr so end_time works whether stored as Date or ISO string.
 */
async function updateResolvedMarkets(): Promise<void> {
  const db = await connectDb();
  const marketsCol = db.collection<RawMarketDoc>(COLL.raw_markets);
  const now = new Date();
  const result = await marketsCol.updateMany(
    {
      $expr: { $lt: [{ $toDate: "$end_time" }, now] },
      resolved: { $ne: true },
    },
    { $set: { resolved: true } }
  );
  if (result.modifiedCount > 0) {
    console.info(`[data-processor] Marked ${result.modifiedCount} markets as resolved`);
  }
}

async function runProcessor(): Promise<void> {
  startHealthServer("data-processor");
  await connectDb();
  await ensureIndexes();
  while (true) {
    try {
      await processRawToClean();
      await updateResolvedMarkets();
    } catch (err) {
      console.error("Processor error:", err);
    }
    await new Promise((r) => setTimeout(r, RUN_INTERVAL_MS));
  }
}

runProcessor().catch((e) => {
  console.error(e);
  process.exit(1);
});

export { processRawToClean, updateResolvedMarkets, validateTrade };
