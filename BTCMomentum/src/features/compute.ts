/**
 * Compute full 9-d momentum feature vector at time t.
 */

import type { PriceSeries, VolumeSeries, TradeData, FeatureVector, HistoricalStats } from "../types.js";
import {
  rawEarlyReturn,
  subIntervalReturn,
  earlyReturn0To60,
  acceleration,
  returnZScore,
  pullbackRatio,
  closePositionInRange,
  aggImbalance,
  volRatio,
  efficiency,
  regime,
} from "./formulas.js";

const EPS = 1e-8;

/**
 * Compute momentum features from price/volume/trade data and historical stats.
 * @param priceSeries - Prices from 0 to t (index 0 = P(0), last = P(t)). If t_sec < 60, acceleration uses 0.
 * @param volumeSeries - Same length as priceSeries.
 * @param tradeData - Aggregated aggressive buy/sell volume 0→t.
 * @param stats - Historical stats for Z, VolRatio, Regime.
 * @param t_sec - Evaluation time in seconds (e.g. 120 or 150). Used to resolve P(t-60) when series is time-indexed; here we use last 60 steps if available.
 */
export function computeMomentumFeatures(
  priceSeries: PriceSeries,
  volumeSeries: VolumeSeries,
  tradeData: TradeData,
  stats: HistoricalStats,
  t_sec?: number
): FeatureVector {
  if (priceSeries.length < 2) {
    return [0, 0, 0, 0, 0.5, 0, 1, 0, 1] as FeatureVector;
  }

  const P0 = priceSeries[0];
  const Pt = priceSeries[priceSeries.length - 1];
  const High = Math.max(...priceSeries);
  const Low = Math.min(...priceSeries);

  const R_0t = rawEarlyReturn(P0, Pt);

  // P(t-60): if we have at least 60 points, use priceSeries[length-60]; else use P0 so acceleration = R_60t - 0 (or 0)
  const idx60 = priceSeries.length >= 60 ? priceSeries.length - 60 : 0;
  const Pt_60 = priceSeries[idx60];
  const R_60t = subIntervalReturn(Pt_60, Pt);
  const R_0_60 = earlyReturn0To60(P0, Pt_60);
  const Acceleration = priceSeries.length >= 60 ? acceleration(R_60t, R_0_60) : 0;

  const Z = returnZScore(R_0t, stats.sigma2min);
  const PullbackRatio = pullbackRatio(R_0t, P0, Pt, High, Low);
  const ClosePosition = closePositionInRange(Pt, High, Low);
  const AggImbalance = aggImbalance(tradeData.aggBuyVol, tradeData.aggSellVol);

  const volume0t = volumeSeries.reduce((a, b) => a + b, 0);
  const VolRatio = volRatio(volume0t, stats.avgVolumeSameWindow + EPS);
  const Efficiency = efficiency(priceSeries);
  const Regime = regime(stats.shortTermVol, stats.longTermVol + EPS);

  return [
    R_0t,
    Acceleration,
    Z,
    PullbackRatio,
    ClosePosition,
    AggImbalance,
    VolRatio,
    Efficiency,
    Regime,
  ] as FeatureVector;
}
