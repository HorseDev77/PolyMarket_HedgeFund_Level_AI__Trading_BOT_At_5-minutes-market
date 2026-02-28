/**
 * Ensure indexes for all collections. Run at app startup or via CLI.
 */

import { connectDb } from "./connection.js";
import { COLL } from "./schema.js";

export async function ensureIndexes(): Promise<void> {
  const db = await connectDb();

  await db.collection(COLL.raw_markets).createIndex({ market_id: 1 }, { unique: true });
  await db.collection(COLL.raw_markets).createIndex({ end_time: -1, resolved: 1 });

  await db.collection(COLL.raw_trades).createIndex({ trade_id: 1 }, { unique: true });
  await db.collection(COLL.raw_trades).createIndex({ market_id: 1, block_timestamp: 1 });
  await db.collection(COLL.raw_trades).createIndex({ inserted_at: -1 });

  await db.collection(COLL.raw_btc_prices).createIndex({ timestamp: 1 }, { unique: true });

  await db.collection(COLL.clean_trades).createIndex({ market_id: 1, minute_bucket: 1 });
  await db.collection(COLL.clean_trades).createIndex({ wallet_address: 1 });
  await db.collection(COLL.clean_trades).createIndex(
    { source_trade_id: 1 },
    { unique: true, sparse: true }
  );

  await db.collection(COLL.wallet_master).createIndex({ wallet_address: 1 }, { unique: true });
  await db.collection(COLL.wallet_master).createIndex({ active: 1, cluster_id: 1 });

  await db.collection(COLL.wallet_performance_rolling).createIndex(
    { wallet_address: 1, calculated_at: -1 }
  );

  await db.collection(COLL.wallet_clusters).createIndex({ cluster_id: 1 }, { unique: true });

  await db.collection(COLL.market_features_minute2).createIndex(
    { market_id: 1, feature_version: 1 },
    { unique: true }
  );
  await db.collection(COLL.market_features_minute2).createIndex({ generated_at: -1 });

  await db.collection(COLL.models_registry).createIndex(
    { model_type: 1, active: 1 },
    { partialFilterExpression: { active: true } }
  );
  await db.collection(COLL.models_registry).createIndex({ model_version: 1 });

  await db.collection(COLL.live_predictions_log).createIndex({ timestamp: -1 });
  await db.collection(COLL.live_predictions_log).createIndex({ market_id: 1, timestamp: -1 });

  await db.collection(COLL.executed_trades).createIndex({ market_id: 1, closed_at: -1 });
}
