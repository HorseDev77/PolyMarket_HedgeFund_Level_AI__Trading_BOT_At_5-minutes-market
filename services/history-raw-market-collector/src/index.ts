/**
 * History Raw Market Collector Service.
 *
 * Reads market IDs from history-collector's market-ids.json, fetches each market
 * from the CLOB API, and upserts into raw_markets using the same document format
 * as the data-collector (RawMarketDoc).
 */

import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { connectDb, ensureIndexes, COLL, type RawMarketDoc } from "@kig/polymarket-db";

const CLOB_API = "https://clob.polymarket.com";
const BAR_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const FETCH_DELAY_MS = 200; // avoid rate limits
const DEFAULT_MARKET_IDS_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../history-collector/market-ids.json"
);

/** CLOB API token (tokens[]); outcome is "Up"/"Down" for BTC 5m, winner true = resolved side. */
interface ClobToken {
  outcome?: string;
  winner?: boolean;
}

/** CLOB API GET /markets/{conditionId} response (relevant fields). */
interface ClobMarketResponse {
  condition_id?: string;
  question?: string;
  end_date_iso?: string;
  closed?: boolean;
  active?: boolean;
  tokens?: ClobToken[];
}

/** market-ids.json shape. */
interface MarketIdsFile {
  market_ids?: string[];
  count?: number;
  fetched_at?: string;
}

function toIso(value: string | undefined): string {
  if (!value || typeof value !== "string") return new Date().toISOString();
  const d = new Date(value);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

/**
 * Derive outcome (0 = DOWN, 1 = UP) from CLOB tokens when market is closed.
 * Uses tokens[].winner and tokens[].outcome ("Up" / "Down").
 */
function outcomeFromClob(api: ClobMarketResponse): 0 | 1 | undefined {
  if (!api.closed || !Array.isArray(api.tokens)) return undefined;
  const winner = api.tokens.find((t) => t.winner === true);
  if (!winner || winner.outcome == null) return undefined;
  const o = String(winner.outcome).toLowerCase();
  if (o === "up") return 1;
  if (o === "down") return 0;
  return undefined;
}

/**
 * Map CLOB market response to RawMarketDoc (same format as data-collector).
 * Sets outcome (0 = DOWN, 1 = UP) when market is resolved and CLOB has winner.
 */
function toRawMarketDoc(
  conditionId: string,
  api: ClobMarketResponse,
  created_at: string
): Omit<RawMarketDoc, "_id"> {
  const end_time = toIso(api.end_date_iso);
  const endMs = new Date(end_time).getTime();
  const startMs = endMs - BAR_DURATION_MS;
  const start_time = new Date(startMs).toISOString();
  const resolved = Boolean(api.closed);
  const outcome = outcomeFromClob(api);

  const doc: Omit<RawMarketDoc, "_id"> = {
    market_id: conditionId,
    question: typeof api.question === "string" ? api.question : "",
    start_time,
    end_time,
    resolved,
    created_at,
  };
  if (outcome !== undefined) doc.outcome = outcome;
  return doc;
}

async function fetchMarketByConditionId(conditionId: string): Promise<ClobMarketResponse | null> {
  const url = `${CLOB_API}/markets/${encodeURIComponent(conditionId)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as ClobMarketResponse;
  return data;
}

async function loadMarketIds(path: string): Promise<string[]> {
  const raw = await readFile(path, "utf-8");
  const parsed = JSON.parse(raw) as MarketIdsFile;
  const ids = parsed.market_ids;
  if (!Array.isArray(ids)) return [];
  return ids.filter((id): id is string => typeof id === "string" && id.length > 0);
}

async function main(): Promise<void> {
  const marketIdsPath = process.env.MARKET_IDS_PATH ?? DEFAULT_MARKET_IDS_PATH;
  console.info("[history-raw-market-collector] Loading market IDs from:", marketIdsPath);

  const marketIds = await loadMarketIds(marketIdsPath);
  console.info("[history-raw-market-collector] Loaded", marketIds.length, "market IDs");

  const db = await connectDb();
  await ensureIndexes();
  const col = db.collection<RawMarketDoc>(COLL.raw_markets);
  const created_at = new Date().toISOString();

  let inserted = 0;
  let updated = 0;
  let failed = 0;
  let skipped = 0;

  for (let i = 0; i < marketIds.length; i++) {
    const marketId = marketIds[i];
    if (i > 0 && FETCH_DELAY_MS > 0) {
      await new Promise((r) => setTimeout(r, FETCH_DELAY_MS));
    }

    try {
      const api = await fetchMarketByConditionId(marketId);
      if (!api) {
        failed += 1;
        if (i < 5 || failed <= 3) {
          console.warn("[history-raw-market-collector] No data for market_id:", marketId);
        }
        continue;
      }

      const conditionId = api.condition_id ?? marketId;
      const doc = toRawMarketDoc(conditionId, api, created_at);

      const result = await col.updateOne(
        { market_id: doc.market_id },
        { $set: doc },
        { upsert: true }
      );

      if (result.upsertedCount > 0) inserted += 1;
      else if (result.modifiedCount > 0) updated += 1;
      else skipped += 1;

      if ((i + 1) % 100 === 0) {
        console.info(
          `[history-raw-market-collector] Progress ${i + 1}/${marketIds.length} — inserted=${inserted} updated=${updated} skipped=${skipped} failed=${failed}`
        );
      }
    } catch (err) {
      failed += 1;
      console.warn("[history-raw-market-collector] Error for market_id:", marketId, err);
    }
  }

  console.info(
    "[history-raw-market-collector] Done. inserted=%s updated=%s skipped=%s failed=%s",
    inserted,
    updated,
    skipped,
    failed
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
