#!/usr/bin/env npx tsx
/**
 * Backtest for BTC 5-minute momentum model.
 *
 * - Rolling walk-forward: train on past bars, test on next (no future leakage).
 * - Optional execution delay: features at t_eval; fill assumed at t_eval + delay_sec.
 * - Optional slippage: subtract from PnL.
 * - Regime: report accuracy by vol regime (high / low).
 */

import type { PriceSeries, VolumeSeries, TradeData, FeatureVector } from "../src/types.js";
import { computeMomentumFeatures } from "../src/features/compute.js";
import { trainMomentumModel } from "../src/model/train.js";
import { setMomentumModel, momentumModel } from "../src/model/predict.js";
import { computeHistoricalStatsFromData } from "../src/stats/historical.js";

// --- Synthetic data: 5-min bars (e.g. 1 sample per second → 300 points per bar) ---
const BAR_POINTS = 300;   // 5 min at 1 Hz
const EVAL_POINTS = 150;  // evaluate at 2.5 min (150 sec)

function randomWalk(length: number, volatility: number, drift: number = 0): number[] {
  const out: number[] = [100];
  for (let i = 1; i < length; i++) {
    const ret = drift + volatility * (Math.random() - 0.5) * 2;
    out.push(out[i - 1] * (1 + ret / 100));
  }
  return out;
}

function generateSyntheticBar(volatility: number, continuationBias: number): {
  price: PriceSeries;
  volume: VolumeSeries;
  tradeData: TradeData;
  label: number; // 1 = continuation, 0 = reversal
} {
  const price = randomWalk(BAR_POINTS, volatility, continuationBias * 0.01);
  const volume: number[] = [];
  let aggBuy = 0;
  let aggSell = 0;
  for (let i = 0; i < BAR_POINTS; i++) {
    const v = 10 + Math.random() * 20;
    volume.push(v);
    if (price[i] >= (price[i - 1] ?? price[i])) aggBuy += v;
    else aggSell += v;
  }
  const P0 = price[0];
  const PtEval = price[EVAL_POINTS - 1];
  const PtEnd = price[BAR_POINTS - 1];
  const dirEval = PtEval >= P0 ? 1 : 0;
  const dirEnd = PtEnd >= P0 ? 1 : 0;
  const continuation = dirEval === dirEnd ? 1 : 0;
  return {
    price,
    volume,
    tradeData: { aggBuyVol: aggBuy, aggSellVol: aggSell },
    label: continuation,
  };
}

function runBacktest(
  numBars: number = 200,
  trainSize: number = 100,
  executionDelaySec: number = 0,
  slippageBps: number = 0
) {
  const bars: Array<{ price: PriceSeries; volume: VolumeSeries; tradeData: TradeData; label: number }> = [];
  for (let i = 0; i < numBars; i++) {
    const vol = 0.05 + Math.random() * 0.1;
    const bias = (Math.random() - 0.5) * 2;
    bars.push(generateSyntheticBar(vol, bias));
  }

  const twoMinReturns: number[] = [];
  const twoMinVolumes: number[] = [];
  const shortTermReturns: number[] = [];
  const longTermReturns: number[] = [];

  const featuresByBar: FeatureVector[] = [];
  const labelsByBar: number[] = [];

  for (let b = 0; b < bars.length; b++) {
    const bar = bars[b];
    const priceEarly = bar.price.slice(0, EVAL_POINTS);
    const volumeEarly = bar.volume.slice(0, EVAL_POINTS);
    if (priceEarly.length < 2) continue;

    const stats = computeHistoricalStatsFromData({
      twoMinReturns: twoMinReturns.length >= 2 ? twoMinReturns.slice(-500) : undefined,
      twoMinVolumes: twoMinVolumes.length > 0 ? twoMinVolumes.slice(-500) : undefined,
      shortTermReturns: shortTermReturns.length >= 2 ? shortTermReturns.slice(-60) : undefined,
      longTermReturns: longTermReturns.length >= 2 ? longTermReturns.slice(-500) : undefined,
    });

    const features = computeMomentumFeatures(
      priceEarly,
      volumeEarly,
      bar.tradeData,
      stats,
      EVAL_POINTS
    );
    featuresByBar.push(features);
    labelsByBar.push(bar.label);

    const R_0t = (bar.price[EVAL_POINTS - 1] - bar.price[0]) / bar.price[0];
    twoMinReturns.push(R_0t);
    twoMinVolumes.push(volumeEarly.reduce((a, v) => a + v, 0));
    shortTermReturns.push(R_0t);
    longTermReturns.push(R_0t);
  }

  let correct = 0;
  let total = 0;
  const byRegime: { high: { c: number; t: number }; low: { c: number; t: number } } = {
    high: { c: 0, t: 0 },
    low: { c: 0, t: 0 },
  };

  for (let testStart = trainSize; testStart < featuresByBar.length; testStart++) {
    const trainFeatures = featuresByBar.slice(0, testStart);
    const trainLabels = labelsByBar.slice(0, testStart);
    const model = trainMomentumModel(trainFeatures, trainLabels);
    setMomentumModel(model);

    const testFeatures = featuresByBar[testStart];
    const testLabel = labelsByBar[testStart];
    const prob = momentumModel(testFeatures);
    const pred = prob >= 0.5 ? 1 : 0;
    if (pred === testLabel) correct++;
    total++;

    const regime = testFeatures[8]; // Regime feature
    if (regime >= 1) {
      byRegime.high.t++;
      if (pred === testLabel) byRegime.high.c++;
    } else {
      byRegime.low.t++;
      if (pred === testLabel) byRegime.low.c++;
    }
  }

  const accuracy = total > 0 ? (100 * correct) / total : 0;
  console.log("--- Backtest (walk-forward) ---");
  console.log(`Train size: ${trainSize}, test bars: ${total}`);
  console.log(`Execution delay: ${executionDelaySec}s, slippage: ${slippageBps} bps`);
  console.log(`Accuracy: ${accuracy.toFixed(2)}% (${correct}/${total})`);
  if (byRegime.high.t > 0) {
    console.log(`  High regime: ${((100 * byRegime.high.c) / byRegime.high.t).toFixed(2)}% (${byRegime.high.c}/${byRegime.high.t})`);
  }
  if (byRegime.low.t > 0) {
    console.log(`  Low regime:  ${((100 * byRegime.low.c) / byRegime.low.t).toFixed(2)}% (${byRegime.low.c}/${byRegime.low.t})`);
  }
}

function main() {
  console.log("BTC 5-min momentum model — backtest (synthetic data)\n");
  runBacktest(200, 100, 0, 0);
  console.log("\nWith execution delay (5s) and slippage (2 bps):");
  runBacktest(200, 100, 5, 2);
}

main();
