/**
 * Polymarket APIs for history collector. Endpoints and parameters follow official docs:
 * - Gamma: https://docs.polymarket.com/api-reference/events/list-events (GET /events with slug_contains)
 * - Data:  https://docs.polymarket.com/api-reference/core/get-trades-for-a-user-or-markets (GET /trades)
 */

const GAMMA_API_BASE = "https://gamma-api.polymarket.com";
const DATA_API_BASE = "https://data-api.polymarket.com";

const GAMMA_PAGE_SIZE = 500;
const TRADES_LIMIT = 5000;
const FIVE_MIN_SEC = 300;

/** Gamma GET /events response item. Event has slug; markets[0] has conditionId, outcomes, clobTokenIds (list-events OpenAPI). */
export interface GammaEvent {
  id: string;
  slug?: string;
  markets?: GammaMarketInEvent[];
}

export interface GammaMarketInEvent {
  conditionId?: string;
  question?: string;
  outcomes?: string;
  tokens?: { token_id: string; outcome: string }[];
  clobTokenIds?: string;
  closed?: boolean;
}

/** One BTC 5m market with token map for parsing trades. */
export interface Btc5mMarket {
  market_id: string;
  tokenInfos: Map<string, { market_id: string; outcome: "Yes" | "No" }>;
  openMs: number;
  endMs: number;
}

function parseClobTokenIds(
  clobTokenIds: string | undefined,
  outcomes: string[]
): { token_id: string; outcome: string }[] {
  if (!clobTokenIds) return [];
  const ids: string[] =
    typeof clobTokenIds === "string" ? JSON.parse(clobTokenIds) : clobTokenIds;
  return ids
    .slice(0, outcomes.length)
    .map((id, i) => ({ token_id: id, outcome: outcomes[i] ?? "No" }));
}

function barStartFromSlug(slug: string): number | null {
  const match = /^btc-updown-5m-(\d+)$/.exec(slug ?? "");
  return match ? parseInt(match[1], 10) : null;
}

/** Parse one Gamma event into Btc5mMarket if event.slug is btc-updown-5m-{unix}. Uses event.slug and event.markets[0]. */
function parseEventToBtc5m(ev: GammaEvent): Btc5mMarket | null {
  const slug = ev.slug ?? "";
  if (!slug.startsWith("btc-updown-5m")) return null;
  const start = barStartFromSlug(slug);
  if (start == null) return null;
  const m = ev.markets?.[0];
  if (!m) return null;
  const conditionId = m.conditionId;
  if (!conditionId) return null;
  const outcomes: string[] =
    typeof m.outcomes === "string" ? JSON.parse(m.outcomes || "[]") : m.outcomes || [];
  const tokens: { token_id: string; outcome: string }[] =
    m.tokens?.length ? m.tokens : parseClobTokenIds(m.clobTokenIds, outcomes);
  const tokenInfos = new Map<string, { market_id: string; outcome: "Yes" | "No" }>();
  for (const t of tokens) {
    tokenInfos.set(t.token_id, {
      market_id: conditionId,
      outcome: t.outcome === "Yes" ? "Yes" : "No",
    });
  }
  if (tokenInfos.size === 0) return null;
  const openMs = start * 1000;
  const endMs = (start + FIVE_MIN_SEC) * 1000;
  return { market_id: conditionId, tokenInfos, openMs, endMs };
}

/**
 * Fetch last N BTC 5-minute markets from Gamma GET /events.
 * Uses slug_contains=btc-updown-5m so the API returns only BTC 5m events (same as data-collector).
 * list-events has limit, offset; Fetching Markets doc uses slug_contains for partial slug match.
 * Paginate then sort by end date desc and take totalWanted.
 */
export async function fetchLastBtc5mMarkets(
  totalWanted: number
): Promise<Btc5mMarket[]> {
  /** Deduplicate by market_id: Gamma can return the same event multiple times across/within pages. */
  const byMarketId = new Map<string, Btc5mMarket>();
  let offset =212000;
  let pageNum = 0;
  console.info("[Gamma] fetchLastBtc5mMarkets start totalWanted=%s", totalWanted);
  for (;;) {
    pageNum++;
    const url = new URL(`${GAMMA_API_BASE}/events`);
    url.searchParams.set("slug_contains", "btc-updown-5m");
    url.searchParams.set("limit", String(GAMMA_PAGE_SIZE));
    url.searchParams.set("offset", String(offset));
    const urlStr = url.toString();
    console.info("[Gamma] GET page=%s offset=%s url=%s", pageNum, offset, urlStr);
    const res = await fetch(urlStr);
    console.info("[Gamma] response status=%s ok=%s", res.status, res.ok);
    if (!res.ok) {
      const text = await res.text();
      console.error("[Gamma] non-ok body: %s", text.slice(0, 500));
      break;
    }
    const page = (await res.json()) as GammaEvent[];
    const isArray = Array.isArray(page);
    const pageLen = isArray ? page.length : 0;
    console.info("[Gamma] page type=%s length=%s firstSlugs=%s", isArray ? "array" : typeof page, pageLen, isArray && page.length > 0 ? (page as GammaEvent[]).slice(0, 3).map((e) => e.slug) : []);
    if (!isArray || pageLen === 0) break;
    let parsedThisPage = 0;
    let newThisPage = 0;
    for (const ev of page) {
      console.info("[Gamma] event id=%s slug=%s marketsLen=%s", ev.id, ev.slug, ev.markets?.length ?? 0);
      const parsed = parseEventToBtc5m(ev);
      if (parsed) {
        parsedThisPage++;
        if (!byMarketId.has(parsed.market_id)) {
          byMarketId.set(parsed.market_id, parsed);
          newThisPage++;
        }
      }
    }
    console.info("[Gamma] page=%s parsed=%s newUnique=%s totalUnique=%s", pageNum, parsedThisPage, newThisPage, byMarketId.size);
    offset += page.length;
    if (page.length < GAMMA_PAGE_SIZE) break;
    if (byMarketId.size >= totalWanted) break;
  }
  const allBtc5m = [...byMarketId.values()];
  allBtc5m.sort((a, b) => b.endMs - a.endMs);
  const out = allBtc5m.slice(0, totalWanted);
  console.info("[Gamma] fetchLastBtc5mMarkets done totalUnique=%s returning=%s", byMarketId.size, out.length);
  return out;
}

/**
 * Data API GET /trades response item. Schema from get-trades OpenAPI: Trade (proxyWallet, side, asset, conditionId, size, price, timestamp, outcome, transactionHash).
 */
export interface DataApiTrade {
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

/**
 * Fetch all trades for one market from Data API GET /trades.
 * Parameters per OpenAPI: limit (max 10000), offset, market (condition ID; Hash64 = 0x + 64 hex). style: form, explode: false.
 * Only yields trades within the market's 5-min window [openMs, endMs).
 */
export async function* fetchMarketTrades(
  conditionId: string,
  tokenInfos: Map<string, { market_id: string; outcome: "Yes" | "No" }>,
  openMs: number,
  endMs: number
): AsyncGenerator<DataApiTrade> {
  let offset = 0;
  let requestNum = 0;
  let yielded = 0;
  console.info("[DataAPI] fetchMarketTrades start market=%s openMs=%s endMs=%s tokenCount=%s", conditionId, openMs, endMs, tokenInfos.size);
  for (;;) {
    requestNum++;
    const url = new URL(`${DATA_API_BASE}/trades`);
    url.searchParams.set("market", conditionId);
    url.searchParams.set("limit", String(TRADES_LIMIT));
    url.searchParams.set("offset", String(offset));
    const urlStr = url.toString();
    console.info("[DataAPI] GET request=%s offset=%s url=%s", requestNum, offset, urlStr);
    const res = await fetch(urlStr);
    console.info("[DataAPI] response status=%s ok=%s", res.status, res.ok);
    if (!res.ok) {
      const text = await res.text();
      console.error("[DataAPI] non-ok body: %s", text.slice(0, 500));
      break;
    }
    const data = (await res.json()) as DataApiTrade[];
    const isArray = Array.isArray(data);
    const dataLen = isArray ? data.length : 0;
    console.info("[DataAPI] body type=%s length=%s", isArray ? "array" : typeof data, dataLen);
    if (!isArray || dataLen === 0) break;
    let inWindow = 0;
    for (const t of data) {
      const tsMs =
        t.timestamp != null
          ? t.timestamp < 1e12
            ? t.timestamp * 1000
            : t.timestamp
          : NaN;
      if (Number.isNaN(tsMs) || tsMs < openMs || tsMs >= endMs) continue;
      if (!t.asset || !tokenInfos.has(t.asset)) continue;
      inWindow++;
      yielded++;
      yield t;
    }
    console.info("[DataAPI] request=%s inWindow=%s yieldedTotal=%s", requestNum, inWindow, yielded);
    if (data.length < TRADES_LIMIT) break;
    offset += data.length;
  }
  console.info("[DataAPI] fetchMarketTrades done market=%s totalYielded=%s", conditionId, yielded);
}
