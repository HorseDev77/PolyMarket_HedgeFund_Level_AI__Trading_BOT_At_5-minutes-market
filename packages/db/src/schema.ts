/**
 * MongoDB schema — polymarket_btc_bot.
 * Raw data is never modified. All types match the master spec.
 */

/** 2.1 raw_markets */
export interface RawMarketDoc {
  _id?: unknown;
  market_id: string;
  question: string;
  start_time: Date | string;
  end_time: Date | string;
  resolved: boolean;
  outcome?: 0 | 1; // 1 = UP, 0 = DOWN
  created_at: Date | string;
}

/** 2.2 raw_trades — append-only */
export interface RawTradeDoc {
  _id?: unknown;
  trade_id: string;
  market_id: string;
  wallet_address: string;
  side: "UP" | "DOWN";
  price: number;
  size: number;
  tx_hash: string;
  block_timestamp: Date | string;
  api_received_timestamp: Date | string;
  inserted_at: Date | string;
}

/** 2.3 raw_btc_prices — 1 second resolution */
export interface RawBtcPriceDoc {
  _id?: unknown;
  timestamp: Date | string;
  bid: number;
  ask: number;
  mid: number;
  volume: number;
}

/** 2.4 clean_trades — after validation and timestamp alignment */
export interface CleanTradeDoc {
  _id?: unknown;
  market_id: string;
  wallet_address: string;
  side: "UP" | "DOWN";
  price: number;
  size: number;
  timestamp_aligned: Date | string;
  minute_bucket: number; // 0..5
  /** For deduplication against raw_trades.trade_id */
  source_trade_id?: string;
}

/** 2.5 wallet_master — one document per wallet */
export interface WalletMasterDoc {
  _id?: unknown;
  wallet_address: string;
  first_seen: Date | string;
  total_trades: number;
  total_profit: number;
  historical_ev: number;
  historical_sharpe: number;
  avg_entry_minute: number;
  max_drawdown: number;
  cluster_id: string;
  active: boolean;
  score_version: string;
  updated_at: Date | string;
}

/** 2.6 wallet_performance_rolling */
export interface WalletPerformanceRollingDoc {
  _id?: unknown;
  wallet_address: string;
  rolling_window_size: number;
  rolling_ev: number;
  rolling_sharpe: number;
  last_n_trades: number;
  decay_flag: boolean;
  calculated_at: Date | string;
}

/** 2.7 wallet_clusters */
export interface WalletClusterDoc {
  _id?: unknown;
  cluster_id: string;
  wallet_addresses: string[];
  cluster_score: number;
  created_at: Date | string;
}

/** 2.8 market_features_minute2 — feature store */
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

export interface MarketFeaturesMinute2Doc {
  _id?: unknown;
  market_id: string;
  feature_version: string;
  wallet_features: WalletFeaturesMinute2;
  momentum_features: MomentumFeaturesMinute2;
  final_outcome?: 0 | 1;
  generated_at: Date | string;
}

/** 2.9 models_registry */
export interface ModelsRegistryDoc {
  _id?: unknown;
  model_name: string;
  model_version: string;
  model_type: "wallet" | "momentum" | "ensemble";
  training_window_start: Date | string;
  training_window_end: Date | string;
  feature_version: string;
  metrics: {
    auc: number;
    logloss: number;
    calibration_error: number;
  };
  file_path: string;
  created_at: Date | string;
  active: boolean;
}

/** 2.10 live_predictions_log — every live prediction */
export interface LivePredictionsLogDoc {
  _id?: unknown;
  market_id: string;
  timestamp: Date | string;
  wallet_probability: number;
  momentum_probability: number;
  ensemble_probability: number;
  market_probability: number;
  edge: number;
  position_size: number;
  decision: "TRADE" | "SKIP";
  model_version: string;
  feature_version: string;
}

/** 2.11 executed_trades */
export interface ExecutedTradeDoc {
  _id?: unknown;
  market_id: string;
  side: "UP" | "DOWN";
  entry_price: number;
  exit_price: number;
  size: number;
  model_probability: number;
  market_probability: number;
  edge_at_entry: number;
  pnl: number;
  closed_at: Date | string;
}

export const DB_NAME = "polymarket_btc_bot";
export const COLL = {
  raw_markets: "raw_markets",
  raw_trades: "raw_trades",
  raw_btc_prices: "raw_btc_prices",
  clean_trades: "clean_trades",
  wallet_master: "wallet_master",
  wallet_performance_rolling: "wallet_performance_rolling",
  wallet_clusters: "wallet_clusters",
  market_features_minute2: "market_features_minute2",
  models_registry: "models_registry",
  live_predictions_log: "live_predictions_log",
  executed_trades: "executed_trades",
} as const;
