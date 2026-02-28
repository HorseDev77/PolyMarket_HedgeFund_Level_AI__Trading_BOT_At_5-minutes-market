/**
 * Live Feature Builder (TypeScript).
 * At minute 2: query clean_trades, wallet_master, raw_btc_prices; compute same feature formulas as offline.
 * Feature_version must match training.
 */

import type {
  WalletFeaturesMinute2,
  MomentumFeaturesMinute2,
  LiveFeatureInput,
} from "./types.js";

const FEATURE_VERSION = "v1";

function walletFeatures(input: LiveFeatureInput): WalletFeaturesMinute2 {
  const { trades, walletScores } = input;
  let weighted_direction_score = 0;
  let weighted_size_score = 0;
  let early_entry_score = 0;
  const minutes: number[] = [];

  for (const t of trades) {
    const w = walletScores.get(t.wallet_address) ?? 0;
    if (w <= 0) continue;
    const pos = t.side === "UP" ? 1 : -1;
    weighted_direction_score += w * pos;
    weighted_size_score += w * t.size;
    early_entry_score += w * (1 - t.minute_bucket / 5);
    minutes.push(t.minute_bucket);
  }

  let flow_acceleration = 0;
  if (minutes.length >= 2) {
    const mean = minutes.reduce((a, b) => a + b, 0) / minutes.length;
    const variance = minutes.reduce((s, m) => s + (m - mean) ** 2, 0) / minutes.length;
    flow_acceleration = Math.max(0, 1 - Math.sqrt(variance) / 2);
  } else if (minutes.length === 1) flow_acceleration = 1;

  const cluster_diversity_score = Math.min(1, new Set(trades.map((t) => t.wallet_address)).size / 10);

  return {
    weighted_direction_score,
    weighted_size_score,
    early_entry_score,
    flow_acceleration,
    cluster_diversity_score,
  };
}

function momentumFeatures(input: LiveFeatureInput): MomentumFeaturesMinute2 {
  const { priceSeries, volumeSeries, aggBuyVol, aggSellVol, sigma2min, avgVolumeSameWindow, shortTermVol, longTermVol } = input;
  if (priceSeries.length < 2) {
    return {
      return_0_2: 0,
      acceleration: 0,
      pullback_ratio: 0,
      volume_zscore: 0,
      close_position_ratio: 0.5,
      volatility_regime: 1,
    };
  }
  const P0 = priceSeries[0]!;
  const Pt = priceSeries[priceSeries.length - 1]!;
  const High = Math.max(...priceSeries);
  const Low = Math.min(...priceSeries);
  const return_0_2 = (Pt - P0) / (P0 || 1e-10);
  const idx60 = priceSeries.length >= 60 ? priceSeries.length - 60 : 0;
  const Pt60 = priceSeries[idx60]!;
  const R_60t = (Pt - Pt60) / (Pt60 || 1e-10);
  const R_0_60 = (Pt60 - P0) / (P0 || 1e-10);
  const acceleration = R_60t - R_0_60;
  const impulse = return_0_2 >= 0 ? High - P0 : P0 - Low;
  const pullback = return_0_2 >= 0 ? High - Pt : Pt - Low;
  const pullback_ratio = impulse ? pullback / impulse : 0;
  const volume0t = volumeSeries.reduce((a, b) => a + b, 0);
  const volume_zscore = avgVolumeSameWindow ? (volume0t - avgVolumeSameWindow) / (Math.sqrt(avgVolumeSameWindow) || 1) : 0;
  const close_position_ratio = High > Low ? (Pt - Low) / (High - Low) : 0.5;
  const volatility_regime = longTermVol ? shortTermVol / longTermVol : 1;

  return {
    return_0_2,
    acceleration,
    pullback_ratio,
    volume_zscore,
    close_position_ratio,
    volatility_regime,
  };
}

/**
 * Build market_features_minute2-compatible features at minute 2.
 * Must match offline (Python) formulas exactly for same feature_version.
 */
export function buildLiveFeatures(input: LiveFeatureInput): {
  feature_version: string;
  wallet_features: WalletFeaturesMinute2;
  momentum_features: MomentumFeaturesMinute2;
} {
  return {
    feature_version: FEATURE_VERSION,
    wallet_features: walletFeatures(input),
    momentum_features: momentumFeatures(input),
  };
}

export { FEATURE_VERSION };
