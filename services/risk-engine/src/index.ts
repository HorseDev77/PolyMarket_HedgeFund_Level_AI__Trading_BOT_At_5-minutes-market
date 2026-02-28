/**
 * Risk Engine (TypeScript).
 * Handles: Kelly-adjusted sizing, max position per market, daily max loss,
 * profit lock, volatility-based size reduction, edge-confidence scaling.
 * Risk must be independent from signal.
 */

export interface RiskParams {
  kellyFraction: number;
  maxPositionPerMarket: number;
  dailyMaxLoss: number;
  volatilityScale: number;
  edgeConfidenceScale: boolean;
}

export interface RiskDecision {
  positionSize: number;
  allowed: boolean;
  reason?: string;
}

const DEFAULT_PARAMS: RiskParams = {
  kellyFraction: 0.25,
  maxPositionPerMarket: 1000,
  dailyMaxLoss: 5000,
  volatilityScale: 1,
  edgeConfidenceScale: true,
};

/**
 * Kelly-inspired size: f * (edge / odds) capped by max position and daily loss.
 */
export function computePositionSize(
  edge: number,
  marketProbability: number,
  dailyPnl: number,
  params: RiskParams = DEFAULT_PARAMS
): RiskDecision {
  if (Math.abs(edge) < 1e-6)
    return { positionSize: 0, allowed: false, reason: "No edge" };
  if (dailyPnl <= -params.dailyMaxLoss)
    return { positionSize: 0, allowed: false, reason: "Daily max loss reached" };

  const odds = marketProbability <= 0 || marketProbability >= 1
    ? 1
    : (1 - marketProbability) / marketProbability;
  const rawKelly = params.kellyFraction * (edge / (odds || 1));
  let size = Math.min(
    params.maxPositionPerMarket,
    Math.max(0, rawKelly * 1000) * params.volatilityScale
  );
  if (params.edgeConfidenceScale) size *= Math.min(1, Math.abs(edge) * 2);
  return { positionSize: Math.round(size * 100) / 100, allowed: true };
}

export { DEFAULT_PARAMS };

import { startHealthServer } from "./health.js";
startHealthServer("risk-engine");
