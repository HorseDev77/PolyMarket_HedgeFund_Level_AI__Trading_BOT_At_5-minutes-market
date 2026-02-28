/**
 * Feature engine types. Must match market_features_minute2 schema and offline (Python) formulas.
 */

export interface WalletFeaturesMinute2 {
  weighted_direction_score: number;
  weighted_size_score: number;
  early_entry_score: number;
  flow_acceleration: number;
  cluster_diversity_score: number;
}

export interface MomentumFeaturesMinute2 {
  return_0_2: number;
  acceleration: number;
  pullback_ratio: number;
  volume_zscore: number;
  close_position_ratio: number;
  volatility_regime: number;
}

export interface LiveFeatureInput {
  marketId: string;
  /** Trades in minute 0–2 with wallet addresses and sizes */
  trades: Array<{
    wallet_address: string;
    side: "UP" | "DOWN";
    size: number;
    minute_bucket: number;
  }>;
  /** Wallet score lookup (from wallet-engine reader) */
  walletScores: Map<string, number>;
  clusterScores?: Map<string, number>;
  /** Price series from bar open to minute 2 (e.g. 120 points at 1Hz) */
  priceSeries: number[];
  volumeSeries: number[];
  /** Agg buy/sell volume 0→2min */
  aggBuyVol: number;
  aggSellVol: number;
  /** Historical stats for z-score / regime */
  sigma2min: number;
  avgVolumeSameWindow: number;
  shortTermVol: number;
  longTermVol: number;
}
