/**
 * Unit tests for feature formulas.
 * Run with: npx tsx tests/features.test.ts (or after build: node --test dist/tests/features.test.js)
 */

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
} from "../src/features/formulas.js";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

// Raw early return
assert(rawEarlyReturn(100, 101) === 0.01, "R_0t up");
assert(rawEarlyReturn(100, 99) === -0.01, "R_0t down");
assert(rawEarlyReturn(0, 1) === 0, "P0=0 guard");

// Sub-interval and acceleration
assert(subIntervalReturn(100, 102) === 0.02, "R_60t");
assert(earlyReturn0To60(100, 100.5) === 0.005, "R_0_60");
assert(acceleration(0.02, 0.005) === 0.015, "Acceleration positive");

// Z-score
assert(returnZScore(0.01, 0.001) === 10, "Z");
assert(returnZScore(0.01, 0) === 0, "Z sigma=0 guard");

// Pullback (bullish: high 105, P0 100, Pt 103 → impulse 5, pullback 2 → 0.4)
assert(Math.abs(pullbackRatio(0.05, 100, 103, 105, 99) - 0.4) < 1e-6, "PullbackRatio bullish");

// Close position
assert(closePositionInRange(104, 105, 100) === 0.8, "ClosePosition near high");
assert(closePositionInRange(101, 105, 100) === 0.2, "ClosePosition near low");

// Agg imbalance
assert(aggImbalance(60, 40) === 0.2, "AggImbalance");
assert(aggImbalance(0, 0) === 0, "AggImbalance zero guard");

// Vol ratio
assert(volRatio(2, 1) === 2, "VolRatio");
assert(volRatio(1, 0) === 1, "VolRatio zero denom guard");

// Efficiency: straight line → 1
assert(Math.abs(efficiency([0, 1, 2, 3]) - 1) < 1e-6, "Efficiency straight line");
assert(efficiency([1]) === 0, "Efficiency single point");

// Regime
assert(regime(0.002, 0.001) === 2, "Regime");

console.log("All feature formula tests passed.");
export {};
