/**
 * BTC 1s price feed from Binance: bookTicker (bid/ask/mid) + ticker (volume).
 * Per-second volume = difference of 24hr ticker base volume between consecutive ticks.
 */

import type { RawBtcPriceDoc } from "@kig/polymarket-db";

/** Combined stream: bookTicker + ticker in one connection */
const BINANCE_WS = "wss://stream.binance.com:9443/stream?streams=btcusdt@bookTicker/btcusdt@ticker";
const SAMPLE_INTERVAL_MS = 1000;

/** Binance bookTicker payload (inside combined stream .data). */
interface BookTickerData {
  b?: string;
  a?: string;
}

/** Binance 24hr ticker payload (inside combined stream .data). v = base volume (BTC), q = quote volume (USDT). */
interface TickerData {
  v?: string;
  q?: string;
}

/** Combined stream message wrapper */
interface CombinedMessage {
  stream?: string;
  data?: BookTickerData | TickerData;
}

export async function streamBtcPrices(
  onTick: (doc: Omit<RawBtcPriceDoc, "_id">) => Promise<void>
): Promise<void> {
  const ws = new WebSocket(BINANCE_WS);
  let lastBid = 0;
  let lastAsk = 0;
  /** 24hr cumulative base volume (BTC) from last ticker message */
  let lastTickerVolume = 0;
  /** 24hr volume at previous 1s tick; diff gives per-second volume */
  let prevPeriodVolume = 0;

  const connectionPromise = new Promise<void>((_, reject) => {
    ws.onclose = () => reject(new Error("Binance BTC WS closed"));
    ws.onerror = () => reject(new Error("Binance BTC WS error"));
  });

  ws.onmessage = (event: MessageEvent) => {
    try {
      const envelope = JSON.parse(event.data as string) as CombinedMessage;
      const stream = envelope.stream ?? "";
      const data = envelope.data;
      if (!data) return;

      if (stream === "btcusdt@bookTicker") {
        const d = data as BookTickerData;
        const b = d.b != null ? parseFloat(d.b) : 0;
        const a = d.a != null ? parseFloat(d.a) : 0;
        if (b > 0 && a > 0) {
          lastBid = b;
          lastAsk = a;
        }
      } else if (stream === "btcusdt@ticker") {
        const d = data as TickerData;
        const v = d.v != null ? parseFloat(d.v) : 0;
        if (v >= 0) lastTickerVolume = v;
      }
    } catch {
      // ignore parse errors
    }
  };

  const interval = setInterval(async () => {
    if (lastBid <= 0 || lastAsk <= 0) return;
    const mid = (lastBid + lastAsk) / 2;
    const ts = new Date();
    ts.setMilliseconds(0);
    const volumeThisSecond = Math.max(0, lastTickerVolume - prevPeriodVolume);
    prevPeriodVolume = lastTickerVolume;
    try {
      await onTick({
        timestamp: ts.toISOString(),
        bid: lastBid,
        ask: lastAsk,
        mid,
        volume: volumeThisSecond,
      });
    } catch (err) {
      console.error("BTC onTick error:", err);
    }
  }, SAMPLE_INTERVAL_MS);

  try {
    await connectionPromise;
  } finally {
    clearInterval(interval);
  }
}
