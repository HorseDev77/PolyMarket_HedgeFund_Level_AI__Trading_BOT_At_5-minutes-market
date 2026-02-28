/**
 * Historical stats for Z-score, VolRatio, and Regime.
 * Can use defaults (stub) or compute from rolling data.
 */

import type { HistoricalStats } from "../types.js";
import type { StatsConfig, HistoricalStatsInput } from "./types.js";

const DEFAULT_SIGMA = 0.001;
const DEFAULT_AVG_VOL = 1;
const DEFAULT_SHORT_VOL = 0.001;
const DEFAULT_LONG_VOL = 0.002;

function std(arr: number[]): number {
  if (arr.length < 2) return DEFAULT_SIGMA;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((sum, x) => sum + (x - mean) ** 2, 0) / arr.length;
  return Math.sqrt(variance) || DEFAULT_SIGMA;
}

function mean(arr: number[]): number {
  if (arr.length === 0) return DEFAULT_AVG_VOL;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

/**
 * Compute HistoricalStats from rolling arrays (no future leakage).
 */
export function computeHistoricalStatsFromData(input: HistoricalStatsInput): HistoricalStats {
  const sigma2min =
    input.twoMinReturns && input.twoMinReturns.length >= 2
      ? std(input.twoMinReturns)
      : DEFAULT_SIGMA;

  const avgVolumeSameWindow =
    input.twoMinVolumes && input.twoMinVolumes.length > 0
      ? mean(input.twoMinVolumes)
      : DEFAULT_AVG_VOL;

  const shortTermVol =
    input.shortTermReturns && input.shortTermReturns.length >= 2
      ? std(input.shortTermReturns)
      : DEFAULT_SHORT_VOL;

  const longTermVol =
    input.longTermReturns && input.longTermReturns.length >= 2
      ? std(input.longTermReturns)
      : DEFAULT_LONG_VOL;

  return {
    sigma2min,
    avgVolumeSameWindow,
    shortTermVol,
    longTermVol,
  };
}

/**
 * Std of 2-min returns over past 30 days (or configured lookback).
 * Use computeHistoricalStatsFromData when you have actual returns.
 */
export function getHistorical2minStd(_config?: StatsConfig): number {
  return DEFAULT_SIGMA;
}

/**
 * Avg volume over same time window (e.g. same 2-min slot of day).
 */
export function getAvgVolumeSameWindow(_config?: StatsConfig): number {
  return DEFAULT_AVG_VOL;
}

/**
 * Short-term vol (e.g. last 1–2h).
 */
export function getShortTermVol(_config?: StatsConfig): number {
  return DEFAULT_SHORT_VOL;
}

/**
 * Long-term vol (e.g. 5–20 days).
 */
export function getLongTermVol(_config?: StatsConfig): number {
  return DEFAULT_LONG_VOL;
}

/**
 * Build HistoricalStats from current defaults or from provided data.
 */
export function getHistoricalStats(config?: StatsConfig, data?: HistoricalStatsInput): HistoricalStats {
  if (data) return computeHistoricalStatsFromData(data);
  return {
    sigma2min: getHistorical2minStd(config),
    avgVolumeSameWindow: getAvgVolumeSameWindow(config),
    shortTermVol: getShortTermVol(config),
    longTermVol: getLongTermVol(config),
  };
}
