/**
 * Types for BTC 5-minute momentum model.
 * All series are from market open (t=0) to current evaluation time t.
 */

/** Price at each time step (e.g. per second or per tick). Index 0 = P(0). */
export type PriceSeries = number[];

/** Volume at each time step (same length as price series). */
export type VolumeSeries = number[];

/** Single trade with aggressor side for flow imbalance. */
export interface TradeTick {
  timestamp: number;
  price: number;
  size: number;
  side: "buy" | "sell"; // aggressor side
}

/** Aggregated volumes 0→t for aggressive flow. */
export interface TradeData {
  aggBuyVol: number;
  aggSellVol: number;
  /** Optional: raw ticks if you aggregate elsewhere */
  ticks?: TradeTick[];
}

/**
 * 9-d feature vector at time t.
 * [R_0t, Acceleration, Z, PullbackRatio, ClosePosition, AggImbalance, VolRatio, Efficiency, Regime]
 */
export type FeatureVector = [
  number, // R_0t
  number, // Acceleration
  number, // Z
  number, // PullbackRatio
  number, // ClosePosition
  number, // AggImbalance
  number, // VolRatio
  number, // Efficiency
  number, // Regime
];

/** Historical stats needed for Z, VolRatio, Regime. */
export interface HistoricalStats {
  /** Std of 2-min returns (e.g. rolling 30-day). */
  sigma2min: number;
  /** Avg volume over same time window (e.g. same 2-min slot). */
  avgVolumeSameWindow: number;
  /** Short-term vol (e.g. 1–2h). */
  shortTermVol: number;
  /** Long-term vol (e.g. 5–20 days). */
  longTermVol: number;
}

/** Output of the momentum model. */
export interface MomentumOutput {
  /** P(Continuation) in [0, 1]. */
  momentumScore: number;
  /** Optional label for trading layer. */
  signal?: "Strong Bullish Continuation" | "Strong Bearish Continuation" | "Neutral / No Edge";
}
