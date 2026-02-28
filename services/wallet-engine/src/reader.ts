/**
 * Wallet Engine — Live (TypeScript) reader.
 * Live engine reads wallet_master only. No heavy computation in live loop.
 */

import {
  connectDb,
  COLL,
  type WalletMasterDoc,
  type WalletClusterDoc,
} from "@kig/polymarket-db";

export interface WalletScoreLookup {
  walletAddressToScore: Map<string, number>;
  walletToClusterId: Map<string, string>;
  clusterScore: Map<string, number>;
}

/**
 * Load active wallets and clusters for real-time flow.
 * Returns maps: wallet_address → score (or cluster score), wallet → cluster_id, cluster_id → score.
 */
export async function loadWalletScoreLookup(): Promise<WalletScoreLookup> {
  const db = await connectDb();
  const masterCol = db.collection<WalletMasterDoc>(COLL.wallet_master);
  const clusterCol = db.collection<WalletClusterDoc>(COLL.wallet_clusters);

  const active = await masterCol.find({ active: true }).toArray();
  const clusters = await clusterCol.find({}).toArray();

  const walletAddressToScore = new Map<string, number>();
  const walletToClusterId = new Map<string, string>();
  const clusterScore = new Map<string, number>();

  for (const c of clusters) {
    clusterScore.set(c.cluster_id, c.cluster_score);
    for (const addr of c.wallet_addresses) {
      walletToClusterId.set(addr, c.cluster_id);
      walletAddressToScore.set(addr, c.cluster_score);
    }
  }

  for (const w of active) {
    const score = w.historical_ev * 0.4 + (w.historical_sharpe + 2) / 4 * 0.25 + (5 - w.avg_entry_minute) / 5 * 0.2 - Math.min(1, w.max_drawdown) * 0.15;
    if (!walletToClusterId.has(w.wallet_address)) {
      walletAddressToScore.set(w.wallet_address, Math.max(0, score));
    }
  }

  return {
    walletAddressToScore,
    walletToClusterId,
    clusterScore,
  };
}

export async function getActiveWalletCount(): Promise<number> {
  const db = await connectDb();
  return db.collection<WalletMasterDoc>(COLL.wallet_master).countDocuments({ active: true });
}
