/**
 * MongoDB document types for study data and prediction results.
 */

import type { PriceSeries, VolumeSeries, TradeData, FeatureVector } from "../types.js";

/** Document stored in the study_data collection. */
export interface StudyDataDoc {
  /** When this bar started (UTC ms or ISO string). */
  barStartAt: Date | string;
  /** Market identifier (e.g. "btc", slug). */
  market: string;
  /** Evaluation time in seconds into the bar (e.g. 150 = 2.5 min). */
  evalTsec: number;
  /** Price series from bar open to eval time. */
  priceSeries: PriceSeries;
  /** Volume series (same length as priceSeries). */
  volumeSeries: VolumeSeries;
  /** Aggregated aggressive buy/sell volume 0→t. */
  tradeData: TradeData;
  /** Optional: computed feature vector at eval time. */
  features?: FeatureVector;
  /** When this record was written (UTC). */
  createdAt: Date | string;
}

/** Document stored in the prediction_results collection. */
export interface PredictionResultDoc {
  /** When the prediction was made (UTC). */
  timestamp: Date | string;
  /** Market identifier (e.g. "btc", slug). */
  market: string;
  /** Bar start time (UTC) this prediction refers to. */
  barStartAt: Date | string;
  /** Evaluation time in seconds into the bar (e.g. 150). */
  evalTsec: number;
  /** P(Continuation) in [0, 1]. */
  momentumScore: number;
  /** Signal label. */
  signal: "Strong Bullish Continuation" | "Strong Bearish Continuation" | "Neutral / No Edge";
  /** Optional: feature vector used. */
  features?: FeatureVector;
  /** When this record was written (UTC). */
  createdAt: Date | string;
}
