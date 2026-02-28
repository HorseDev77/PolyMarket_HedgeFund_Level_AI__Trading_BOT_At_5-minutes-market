/**
 * Evaluate momentum, then store study data and prediction result to MongoDB with timestamp.
 */

import type { PriceSeries, VolumeSeries, TradeData, HistoricalStats } from "../types.js";
import { computeMomentumFeatures } from "../features/compute.js";
import { evaluateMomentumSignal } from "../pipeline.js";
import { storeStudyData, storePredictionResult } from "./mongo.js";

export interface EvaluateAndStoreOptions {
  barStartAt: Date | string;
  market: string;
  evalTsec: number;
  priceSeries: PriceSeries;
  volumeSeries: VolumeSeries;
  tradeData: TradeData;
  historicalStats: HistoricalStats;
  /** If true, store study data (price/volume/trade + features). Default true. */
  storeStudy?: boolean;
  /** If true, store prediction result with timestamp. Default true. */
  storePrediction?: boolean;
}

/**
 * Run momentum model, then store study data and prediction result to MongoDB.
 * Timestamp for the prediction is set to now (UTC).
 */
export async function evaluateAndStore(options: EvaluateAndStoreOptions): Promise<{
  momentumScore: number;
  signal: "Strong Bullish Continuation" | "Strong Bearish Continuation" | "Neutral / No Edge";
}> {
  const {
    barStartAt,
    market,
    evalTsec,
    priceSeries,
    volumeSeries,
    tradeData,
    historicalStats,
    storeStudy = true,
    storePrediction = true,
  } = options;

  const features = computeMomentumFeatures(priceSeries, volumeSeries, tradeData, historicalStats, evalTsec);
  const out = evaluateMomentumSignal(priceSeries, volumeSeries, tradeData, historicalStats, evalTsec);
  const signal = out.signal ?? "Neutral / No Edge";

  if (storeStudy) {
    await storeStudyData({
      barStartAt,
      market,
      evalTsec,
      priceSeries,
      volumeSeries,
      tradeData,
      features,
    });
  }

  if (storePrediction) {
    await storePredictionResult({
      market,
      barStartAt,
      evalTsec,
      momentumScore: out.momentumScore,
      signal,
      features,
    });
  }

  return { momentumScore: out.momentumScore, signal };
}
