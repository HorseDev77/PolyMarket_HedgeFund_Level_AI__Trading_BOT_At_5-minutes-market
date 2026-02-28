/**
 * BTC 5-minute momentum model — public API.
 *
 * Usage:
 *   const score = computeMomentumScore(priceSeries, volumeSeries, tradeData, historicalStats, 150);
 *   FinalProbability = 0.4 * score + 0.3 * walletScore + 0.3 * mispricingScore;
 */

export type {
  PriceSeries,
  VolumeSeries,
  TradeData,
  TradeTick,
  FeatureVector,
  HistoricalStats,
  MomentumOutput,
} from "./types.js";

export { computeMomentumFeatures } from "./features/compute.js";
export { computeMomentumScore, evaluateMomentumSignal } from "./pipeline.js";
export { getHistoricalStats, computeHistoricalStatsFromData } from "./stats/historical.js";
export type { StatsConfig, HistoricalStatsInput } from "./stats/types.js";
export {
  setMomentumModel,
  getMomentumModel,
  momentumModel,
  predictMomentum,
  trainAndSetMomentumModel,
} from "./model/predict.js";
export { trainMomentumModel } from "./model/train.js";
export type { TrainedModel } from "./model/train.js";
export { saveModel, loadModel } from "./model/persist.js";

// MongoDB: study data + prediction results with timestamp
export {
  connectDb,
  closeDb,
  getMongoUri,
  storeStudyData,
  storePredictionResult,
  ensureIndexes,
} from "./db/mongo.js";
export { evaluateAndStore } from "./db/store.js";
export type { StudyDataDoc, PredictionResultDoc } from "./db/types.js";
