/**
 * Integration test: mock series → computeMomentumScore in [0, 1].
 */

import { computeMomentumScore, getHistoricalStats } from "../src/index.js";

const priceSeries = [100, 100.2, 100.5, 101, 101.2, 101.5]; // uptrend
const volumeSeries = [10, 12, 11, 15, 14, 16];
const tradeData = { aggBuyVol: 60, aggSellVol: 40 };
const stats = getHistoricalStats();

const score = computeMomentumScore(priceSeries, volumeSeries, tradeData, stats, 150);

if (score < 0 || score > 1) {
  throw new Error(`Expected score in [0,1], got ${score}`);
}

console.log("Pipeline test passed: score =", score);
export {};
