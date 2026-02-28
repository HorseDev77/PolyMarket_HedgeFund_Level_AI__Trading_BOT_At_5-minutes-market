/**
 * Polymarket API client: fetch BTC 5-min markets (Gamma API), stream trades (WebSocket).
 * Uses Gamma "get event by slug" path first; CLOB SDK for getMarket + getMarketTradesEvents (backfill).
 *
 * Refs: https://docs.polymarket.com/ (overview, fetching markets, WebSocket market channel);
 * SDK: @polymarket/clob-client (getMarket, getMarketTradesEvents; no auth for read).
 */

import type { RawMarketDoc, RawTradeDoc } from "@kig/polymarket-db";

const GAMMA_API = "https://gamma-api.polymarket.com";
const DATA_API = "https://data-api.polymarket.com";
const WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
const PING_INTERVAL_MS = 10_000;
/** How often to sync WS subscription with current asset list. Keep ≤ MARKET_REFRESH so new markets are subscribed within the 2-min window. */
const SUBSCRIPTION_SYNC_MS = 30_000;

/** Gamma API event (simplified). */
export interface GammaEvent {
  id: string;
  slug: string;
  title: string;
  active: boolean;
  closed: boolean;
  markets: GammaMarket[];
}

/** Gamma API market (simplified). */
export interface GammaMarket {
  conditionId: string;
  question: string;
  outcomes: string; // JSON array e.g. "[\"Yes\", \"No\"]"
  outcomePrices?: string;
  active: boolean;
  closed: boolean;
  endDateIso?: string;
  /** Array of { token_id, outcome } */
  tokens?: { token_id: string; outcome: string }[];
  /** JSON string array of CLOB token IDs; fallback if tokens missing */
  clobTokenIds?: string;
}

/** Token ID -> market_id (conditionId) and outcome (Yes=UP, No=DOWN). */
export interface TokenInfo {
  market_id: string;
  outcome: "Yes" | "No";
}

/** Per-market time window: only trades in [openMs, windowEndMs) are in "first 2 min after open". */
export interface MarketWindow {
  openMs: number;
  windowEndMs: number;
}

const BAR_DURATION_MINUTES = 5;
const WINDOW_MINUTES_AFTER_OPEN = 2;

/**
 * Build market_id -> window for "first 2 minutes after market open".
 * Market open = end_time - 5 min. Window = [open, open + 2 min).
 */
export function buildMarketWindows(markets: ParsedMarket[]): Map<string, MarketWindow> {
  const map = new Map<string, MarketWindow>();
  for (const m of markets) {
    const endMs = new Date(m.end_time).getTime();
    const openMs = endMs - BAR_DURATION_MINUTES * 60 * 1000;
    const windowEndMs = openMs + WINDOW_MINUTES_AFTER_OPEN * 60 * 1000;
    map.set(m.market_id, { openMs, windowEndMs });
  }
  return map;
}

/** True if timestamp (ISO string or ms) falls in [openMs, windowEndMs). */
export function isInFirstTwoMinutes(
  tradeTimestamp: string | number,
  window: MarketWindow
): boolean {
  const ms = typeof tradeTimestamp === "string" ? new Date(tradeTimestamp).getTime() : tradeTimestamp;
  return ms >= window.openMs && ms < window.windowEndMs;
}

/** Parsed market for internal use. */
export interface ParsedMarket {
  market_id: string;
  question: string;
  start_time: string;
  end_time: string;
  resolved: boolean;
  tokenInfos: Map<string, TokenInfo>;
}

/** Bar duration for BTC 5-min markets (minutes). */
const BAR_DURATION_MS = BAR_DURATION_MINUTES * 60 * 1000;

/** 5-min bar length in seconds (for slug timestamp). */
const FIVE_MIN_SEC = 300;

/**
 * Fetch one event by exact slug (GET /events/slug/{slug}).
 * Slug format: btc-updown-5m-{unix_seconds}, e.g. btc-updown-5m-1772190600 (see polymarket.com/event/btc-updown-5m-1772190600).
 * Returns empty array if 404 or invalid.
 */
async function fetchEventBySlug(slug: string): Promise<GammaEvent[]> {
  const res = await fetch(`${GAMMA_API}/events/slug/${encodeURIComponent(slug)}`);
  if (!res.ok) return [];
  const single = await res.json();
  return single?.id != null ? [single] : Array.isArray(single) ? single : [];
}

/**
 * Fetch events whose slug contains the given string (GET /events?slug_contains=...).
 */
async function fetchEventsBySlugContains(slugPart: string): Promise<GammaEvent[]> {
  const res = await fetch(
    `${GAMMA_API}/events?active=true&closed=false&slug_contains=${encodeURIComponent(slugPart)}&_limit=50`
  );
  if (!res.ok) return [];
  return res.json();
}

/** Parse one Gamma event into a single ParsedMarket; window from slug timestamp (Gamma end_date_iso is date-only). */
function parseEventToMarket(
  ev: GammaEvent,
  openMs: number,
  endMs: number
): ParsedMarket | null {
  const m = ev.markets?.[0];
  if (!m) return null;
  const conditionId = m.conditionId ?? (m as unknown as { condition_id?: string }).condition_id;
  if (!conditionId) return null;
  const outcomes = typeof m.outcomes === "string" ? JSON.parse(m.outcomes || "[]") : m.outcomes || [];
  const tokens: { token_id: string; outcome: string }[] =
    m.tokens && m.tokens.length > 0
      ? m.tokens
      : parseClobTokenIds(m.clobTokenIds, outcomes);
  const tokenInfos = new Map<string, TokenInfo>();
  for (const t of tokens) {
    tokenInfos.set(t.token_id, {
      market_id: conditionId,
      outcome: t.outcome === "Yes" ? "Yes" : "No",
    });
  }
  if (tokenInfos.size === 0) return null;
  return {
    market_id: conditionId,
    question: m.question ?? "",
    start_time: new Date(openMs).toISOString(),
    end_time: new Date(endMs).toISOString(),
    resolved: !!m.closed,
    tokenInfos,
  };
}

/** Extract bar start (Unix sec) from slug btc-updown-5m-{ts}. */
function barStartFromSlug(slug: string): number | null {
  const match = /^btc-updown-5m-(\d+)$/.exec(slug ?? "");
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Fetch the current BTC 5-minute market from Gamma API.
 * Slug = btc-updown-5m-{unix_seconds} (bar start). Gamma end_date_iso is date-only so we use slug for window.
 */
export async function fetchBtcMarkets(): Promise<ParsedMarket[]> {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const barStart = Math.floor(nowSec / FIVE_MIN_SEC) * FIVE_MIN_SEC;
  const openMs = barStart * 1000;
  const endMs = (barStart + FIVE_MIN_SEC) * 1000;

  for (const start of [barStart, barStart - FIVE_MIN_SEC, barStart + FIVE_MIN_SEC]) {
    const events = await fetchEventBySlug(`btc-updown-5m-${start}`);
    if (events.length === 0) continue;
    const ev = events[0];
    const so = start * 1000;
    const eo = (start + FIVE_MIN_SEC) * 1000;
    if (nowMs >= so && nowMs < eo) {
      const parsed = parseEventToMarket(ev, so, eo);
      if (parsed) return [parsed];
    }
  }

  const list = await fetchEventsBySlugContains("btc-updown-5m");
  for (const ev of list) {
    const start = barStartFromSlug(ev.slug ?? "");
    if (start == null) continue;
    const so = start * 1000;
    const eo = (start + FIVE_MIN_SEC) * 1000;
    if (nowMs >= so && nowMs < eo) {
      const parsed = parseEventToMarket(ev, so, eo);
      if (parsed) return [parsed];
    }
  }
  return [];
}

function parseClobTokenIds(
  clobTokenIds: string | undefined,
  outcomes: string[]
): { token_id: string; outcome: string }[] {
  if (!clobTokenIds) return [];
  const ids: string[] = typeof clobTokenIds === "string" ? JSON.parse(clobTokenIds) : clobTokenIds;
  return ids.slice(0, outcomes.length).map((id, i) => ({ token_id: id, outcome: outcomes[i] ?? "No" }));
}

/**
 * Build RawMarketDoc from ParsedMarket for insertRawMarket.
 */
export function toRawMarketDoc(m: ParsedMarket): Omit<RawMarketDoc, "_id" | "created_at"> {
  return {
    market_id: m.market_id,
    question: m.question,
    start_time: m.start_time,
    end_time: m.end_time,
    resolved: m.resolved,
  };
}

/** Data API Trade (GET /trades?market=...) — https://docs.polymarket.com/api-reference/core/get-trades-for-a-user-or-markets */
interface DataApiTrade {
  proxyWallet?: string;
  side?: string;
  asset?: string;
  conditionId?: string;
  size?: number;
  price?: number;
  timestamp?: number;
  outcome?: string;
  transactionHash?: string;
}

/** Match history-collector: Data API allows up to 10000; use 5000 per request for 2m window. */
const DATA_API_TRADES_LIMIT = 5000;

/**
 * Fetch all trades for a market from Data API (public, no auth) in the first 2 minutes after open.
 * GET /trades?market=<conditionId>&limit=5000&offset=...
 * After 2 min of market open, call this to get full 2m trade history and save to DB.
 */
export async function fetchMarketTradesFromDataApi(
  conditionId: string,
  tokenInfoMap: Map<string, TokenInfo>,
  window: MarketWindow,
  onTrade: (doc: Omit<RawTradeDoc, "_id" | "inserted_at">) => Promise<void>,
  normalizeTimestamp: (ts: Date | string | number, fallback?: string) => string
): Promise<number> {
  const nowIso = new Date().toISOString();
  /** Only trades in first 2 minutes: [openMs, windowEndMs). */
  const endMs = window.windowEndMs;
  let totalSaved = 0;
  let offset = 0;
  for (;;) {
    const url = `${DATA_API}/trades?market=${encodeURIComponent(conditionId)}&limit=${DATA_API_TRADES_LIMIT}&offset=${offset}`;
    const res = await fetch(url);
    if (!res.ok) return totalSaved;
    const data = (await res.json()) as DataApiTrade[];
    if (!Array.isArray(data) || data.length === 0) break;
    for (const t of data) {
      const tsMs = t.timestamp != null ? (t.timestamp < 1e12 ? t.timestamp * 1000 : t.timestamp) : NaN;
      if (Number.isNaN(tsMs) || tsMs < window.openMs || tsMs >= endMs) continue;
      const info = t.asset ? tokenInfoMap.get(t.asset) : undefined;
      if (!info) continue;
      const side = String(t.side ?? "").toUpperCase();
      const outcome = String(t.outcome ?? "").toUpperCase();
      const outcomeSide: "UP" | "DOWN" =
        outcome === "YES" ? (side === "BUY" ? "UP" : "DOWN") : side === "BUY" ? "DOWN" : "UP";
      const tradeId = `${t.transactionHash ?? ""}-${t.timestamp ?? ""}`.trim() || `data-api-${conditionId}-${tsMs}-${totalSaved}`;
      const blockTs = normalizeTimestamp(tsMs, nowIso);
      await onTrade({
        trade_id: tradeId,
        market_id: t.conditionId ?? conditionId,
        wallet_address: t.proxyWallet ?? "",
        side: outcomeSide,
        price: Number(t.price ?? 0),
        size: Number(t.size ?? 0),
        tx_hash: t.transactionHash ?? "",
        block_timestamp: blockTs,
        api_received_timestamp: nowIso,
      });
      totalSaved += 1;
    }
    if (data.length < DATA_API_TRADES_LIMIT) break;
    offset += data.length;
  }
  return totalSaved;
}

/** WebSocket last_trade_price message (documented + observed). */
export interface LastTradePriceMessage {
  event_type?: string;
  type?: string;
  asset_id?: string;
  price?: string | number;
  size?: string | number;
  side?: string;
  timestamp?: string | number;
  trade_id?: string;
}

/** State passed to the trade stream; can be updated by a periodic refresh. */
export interface PolymarketStreamState {
  assetIds: string[];
  tokenInfoMap: Map<string, TokenInfo>;
  marketWindowMap: Map<string, MarketWindow>;
}

/**
 * Stream Polymarket trades via WebSocket. Uses getState() so the subscription can be updated
 * when markets refresh (new 5-min markets). Syncs subscription every SUBSCRIPTION_SYNC_MS.
 * Calls onTrade only for trades in the first 2 minutes after market open.
 */
export async function streamPolymarketTrades(
  getState: () => PolymarketStreamState,
  onTrade: (doc: Omit<RawTradeDoc, "_id" | "inserted_at">) => Promise<void>,
  normalizeTimestamp: (ts: Date | string | number, fallback?: string) => string
): Promise<void> {
  if (getState().assetIds.length === 0) {
    return Promise.reject(new Error("No markets to subscribe; skip WS until refresh finds current BTC 5m market"));
  }
  const ws = new WebSocket(WS_URL);
  const apiReceived = new Date().toISOString();
  let lastSubscribedIds = new Set<string>();

  const ping = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send("PING");
  }, PING_INTERVAL_MS);

  const syncSubscription = () => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const { assetIds } = getState();
    const newSet = new Set(assetIds);
    const toAdd = assetIds.filter((id) => !lastSubscribedIds.has(id));
    const toRemove = [...lastSubscribedIds].filter((id) => !newSet.has(id));
    if (toRemove.length > 0) {
      ws.send(JSON.stringify({ operation: "unsubscribe", assets_ids: toRemove }));
    }
    if (toAdd.length > 0) {
      ws.send(
        JSON.stringify({
          operation: "subscribe",
          assets_ids: toAdd,
          custom_feature_enabled: true,
        })
      );
    }
    lastSubscribedIds = new Set(assetIds);
  };

  const connectionPromise = new Promise<void>((_, reject) => {
    ws.onclose = () => {
      clearInterval(ping);
      clearInterval(syncInterval);
      reject(new Error("Polymarket WS closed"));
    };
    ws.onerror = () => {
      clearInterval(ping);
      clearInterval(syncInterval);
      reject(new Error("Polymarket WS error"));
    };
  });

  ws.onopen = () => {
    const { assetIds } = getState();
    if (assetIds.length > 0) {
      ws.send(
        JSON.stringify({
          assets_ids: assetIds,
          type: "market",
          custom_feature_enabled: true,
        })
      );
      lastSubscribedIds = new Set(assetIds);
    }
  };

  const syncInterval = setInterval(syncSubscription, SUBSCRIPTION_SYNC_MS);

  ws.onmessage = (event: MessageEvent) => {
    if (event.data === "PONG") return;
    let data: LastTradePriceMessage | { event_type?: string; type?: string };
    try {
      data = JSON.parse(event.data as string) as LastTradePriceMessage;
    } catch {
      return;
    }
    const type = data.event_type ?? data.type;
    if (type !== "last_trade_price") return;
    const msg = data as LastTradePriceMessage;
    const assetId = msg.asset_id;
    if (!assetId) return;
    const { tokenInfoMap, marketWindowMap } = getState();
    const info = tokenInfoMap.get(assetId);
    if (!info) return;
    const price = typeof msg.price === "string" ? parseFloat(msg.price) : Number(msg.price ?? 0);
    const size = typeof msg.size === "string" ? parseFloat(msg.size) : Number(msg.size ?? 0);
    const side = (msg.side ?? "BUY").toUpperCase();
    const outcomeSide: "UP" | "DOWN" = info.outcome === "Yes" ? (side === "BUY" ? "UP" : "DOWN") : side === "BUY" ? "DOWN" : "UP";
    const tradeId =
      msg.trade_id ??
      `${assetId}-${msg.timestamp ?? Date.now()}-${price}-${size}-${Math.random().toString(36).slice(2, 9)}`;
    const blockTs =
      msg.timestamp != null && msg.timestamp !== ""
        ? normalizeTimestamp(msg.timestamp, apiReceived)
        : apiReceived;
    const window = marketWindowMap.get(info.market_id);
    if (window && !isInFirstTwoMinutes(blockTs, window)) return;
    void onTrade({
      trade_id: String(tradeId),
      market_id: info.market_id,
      wallet_address: "",
      side: outcomeSide,
      price,
      size,
      tx_hash: "",
      block_timestamp: blockTs,
      api_received_timestamp: new Date().toISOString(),
    });
  };

  await connectionPromise;
}
