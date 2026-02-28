/**
 * Resolve current BTC 5m market_id from Gamma API (minimal duplicate of data-collector logic).
 */

const GAMMA_API = "https://gamma-api.polymarket.com";
const FIVE_MIN_SEC = 300;

interface GammaEvent {
  id: string;
  slug?: string;
  markets?: { conditionId?: string }[];
}

async function fetchEventBySlug(slug: string): Promise<GammaEvent[]> {
  const res = await fetch(`${GAMMA_API}/events/slug/${encodeURIComponent(slug)}`);
  if (!res.ok) return [];
  const single = await res.json();
  return single?.id != null ? [single] : Array.isArray(single) ? single : [];
}

function barStartFromSlug(slug: string): number | null {
  const match = /^btc-updown-5m-(\d+)$/.exec(slug ?? "");
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Returns current BTC 5-minute market_id or null if none.
 */
export async function getCurrentBtcMarketId(): Promise<string | null> {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const barStart = Math.floor(nowSec / FIVE_MIN_SEC) * FIVE_MIN_SEC;

  for (const start of [barStart, barStart - FIVE_MIN_SEC, barStart + FIVE_MIN_SEC]) {
    const events = await fetchEventBySlug(`btc-updown-5m-${start}`);
    if (events.length === 0) continue;
    const ev = events[0];
    const so = start * 1000;
    const eo = (start + FIVE_MIN_SEC) * 1000;
    if (nowMs >= so && nowMs < eo) {
      const m = ev.markets?.[0];
      const conditionId = m?.conditionId;
      if (conditionId) return conditionId;
    }
  }
  return null;
}
