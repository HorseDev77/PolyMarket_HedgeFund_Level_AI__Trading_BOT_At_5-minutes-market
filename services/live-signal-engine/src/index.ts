/**
 * Live Signal Engine (TypeScript).
 *
 * Loop: For active BTC market, if minute == 2:
 *   Load active models
 *   Compute wallet_probability, momentum_probability, ensemble_probability
 *   Fetch Polymarket price → compute edge
 *   If |edge| > threshold → pass to risk-engine; else skip
 * Must finish under 300ms.
 */

import { connectDb, COLL, getActiveModel } from "@kig/polymarket-db";
import type { LivePredictionsLogDoc } from "@kig/polymarket-db";
import { loadWalletScoreLookup } from "@kig/wallet-engine";
import { buildLiveFeatures, FEATURE_VERSION } from "@kig/feature-engine";
import { checkTradingGate } from "./trading-gate.js";
import { startHealthServer } from "./health.js";

startHealthServer("live-signal-engine");

/**
 * Placeholder: compute wallet probability from features (in production load .pkl or call Python).
 * Ensemble = weighted average; weights from model registry or config.
 */
function walletProbabilityFromFeatures(
  walletFeatures: { weighted_direction_score: number; weighted_size_score: number; early_entry_score: number; flow_acceleration: number }
): number {
  const s =
    Math.tanh(walletFeatures.weighted_direction_score / 10) * 0.25 +
    Math.tanh(walletFeatures.weighted_size_score / 100) * 0.25 +
    Math.tanh(walletFeatures.early_entry_score / 10) * 0.25 +
    walletFeatures.flow_acceleration * 0.25;
  return 1 / (1 + Math.exp(-(s - 0.5) * 10));
}

/**
 * Placeholder: momentum probability from features (in production use trained model).
 */
function momentumProbabilityFromFeatures(
  momentumFeatures: { return_0_2: number; acceleration: number; close_position_ratio: number }
): number {
  const raw = momentumFeatures.return_0_2 * 2 + momentumFeatures.acceleration * 0.5 + (momentumFeatures.close_position_ratio - 0.5) * 2;
  return 1 / (1 + Math.exp(-raw));
}

/**
 * Placeholder: ensemble = weighted average. Weights from config or registry.
 */
function ensembleProbability(
  walletProb: number,
  momentumProb: number,
  weights: { wallet: number; momentum: number } = { wallet: 0.3, momentum: 0.7 }
): number {
  return weights.wallet * walletProb + weights.momentum * momentumProb;
}

export interface SignalOutput {
  market_id: string;
  wallet_probability: number;
  momentum_probability: number;
  ensemble_probability: number;
  market_probability: number;
  edge: number;
  position_size: number;
  decision: "TRADE" | "SKIP";
  model_version: string;
  feature_version: string;
  gateAllowed: boolean;
}

/**
 * Run one signal step for a market at minute 2.
 * Returns signal + decision; caller passes to risk-engine if TRADE.
 */
export async function runSignalStep(options: {
  marketId: string;
  marketProbability: number;
  featureInput: import("@kig/feature-engine").LiveFeatureInput;
  edgeThreshold: number;
}): Promise<SignalOutput> {
  const { marketId, marketProbability, featureInput, edgeThreshold } = options;
  const start = Date.now();

  const walletCount = await (await import("@kig/wallet-engine")).getActiveWalletCount();
  const [walletModel, momentumModel, ensembleModel] = await Promise.all([
    getActiveModel("wallet"),
    getActiveModel("momentum"),
    getActiveModel("ensemble"),
  ]);
  const gate = await checkTradingGate({
    hasBtcFeed: featureInput.priceSeries.length > 0,
    walletCount,
    hasActiveWalletModel: walletModel != null,
    hasActiveMomentumModel: momentumModel != null,
    hasActiveEnsembleModel: ensembleModel != null,
  });
  if (!gate.allowed) {
    return {
      market_id: marketId,
      wallet_probability: 0.5,
      momentum_probability: 0.5,
      ensemble_probability: 0.5,
      market_probability: marketProbability,
      edge: 0,
      position_size: 0,
      decision: "SKIP",
      model_version: "none",
      feature_version: FEATURE_VERSION,
      gateAllowed: false,
    };
  }

  const { wallet_features, momentum_features } = buildLiveFeatures(featureInput);
  const wallet_probability = walletProbabilityFromFeatures(wallet_features);
  const momentum_probability = momentumProbabilityFromFeatures(momentum_features);
  const ensemble_probability = ensembleProbability(wallet_probability, momentum_probability);
  const edge = ensemble_probability - marketProbability;
  const decision: "TRADE" | "SKIP" = Math.abs(edge) > edgeThreshold ? "TRADE" : "SKIP";
  const position_size = 0; // risk-engine will set

  const modelVersion = (await getActiveModel("ensemble"))?.model_version ?? "v0";

  const logDoc: LivePredictionsLogDoc = {
    market_id: marketId,
    timestamp: new Date().toISOString(),
    wallet_probability,
    momentum_probability,
    ensemble_probability,
    market_probability,
    edge,
    position_size,
    decision,
    model_version: modelVersion,
    feature_version: FEATURE_VERSION,
  };
  const db = await connectDb();
  await db.collection(COLL.live_predictions_log).insertOne(logDoc as LivePredictionsLogDoc);

  const elapsed = Date.now() - start;
  if (elapsed > 300) console.warn("Signal step exceeded 300ms:", elapsed);

  return {
    market_id: marketId,
    wallet_probability,
    momentum_probability,
    ensemble_probability,
    market_probability,
    edge,
    position_size,
    decision,
    model_version: modelVersion,
    feature_version: FEATURE_VERSION,
    gateAllowed: true,
  };
}

export { checkTradingGate };
export type { TradingGateStatus } from "./trading-gate.js";
