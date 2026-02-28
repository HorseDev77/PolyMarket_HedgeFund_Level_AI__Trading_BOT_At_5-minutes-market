/**
 * End-to-end: at time t, compute features → model → MomentumScore and signal.
 */

import type { PriceSeries, VolumeSeries, TradeData, HistoricalStats, MomentumOutput } from "./types.js";
import { computeMomentumFeatures } from "./features/compute.js";
import { predictMomentum } from "./model/predict.js";

/**
 * Evaluate momentum signal at time t.
 * Returns MomentumScore in [0,1] and optional signal label.
 */
export function evaluateMomentumSignal(
  priceSeries: PriceSeries,
  volumeSeries: VolumeSeries,
  tradeData: TradeData,
  historicalStats: HistoricalStats,
  t_sec: number
): MomentumOutput {
  const features = computeMomentumFeatures(priceSeries, volumeSeries, tradeData, historicalStats, t_sec);
  return predictMomentum(features);
}

/**
 * Compute only MomentumScore (for ensemble: 0.4*Momentum + 0.3*Wallet + 0.3*Mispricing).
 */
export function computeMomentumScore(
  priceSeries: PriceSeries,
  volumeSeries: VolumeSeries,
  tradeData: TradeData,
  historicalStats: HistoricalStats,
  t_sec: number
): number {
  const out = evaluateMomentumSignal(priceSeries, volumeSeries, tradeData, historicalStats, t_sec);
  return out.momentumScore;
}
