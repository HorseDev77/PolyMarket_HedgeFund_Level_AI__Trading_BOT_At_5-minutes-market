import type { Request, Response } from "express";
import { connectDb, COLL } from "@kig/polymarket-db";
import type { WalletMasterDoc, WalletClusterDoc } from "@kig/polymarket-db";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

export interface TopWalletRow {
  wallet_address: string;
  score: number;
  cluster_id: string;
  historical_ev: number;
  total_trades: number;
  active: boolean;
}

function walletScore(w: WalletMasterDoc): number {
  return (
    w.historical_ev * 0.4 +
    ((w.historical_sharpe + 2) / 4) * 0.25 +
    ((5 - w.avg_entry_minute) / 5) * 0.2 -
    Math.min(1, w.max_drawdown) * 0.15
  );
}

export async function getTopWallets(req: Request, res: Response): Promise<void> {
  try {
    const limit = Math.min(
      MAX_LIMIT,
      Math.max(1, parseInt(String(req.query.limit), 10) || DEFAULT_LIMIT)
    );

    const db = await connectDb();
    const masterCol = db.collection<WalletMasterDoc>(COLL.wallet_master);
    const clusterCol = db.collection<WalletClusterDoc>(COLL.wallet_clusters);

    const allWallets = await masterCol.find({}).toArray();
    const clusters = await clusterCol.find({}).toArray();
    const walletToClusterId = new Map<string, string>();
    const clusterScoreByAddr = new Map<string, number>();
    for (const c of clusters) {
      for (const addr of c.wallet_addresses) {
        walletToClusterId.set(addr, c.cluster_id);
        clusterScoreByAddr.set(addr, c.cluster_score);
      }
    }

    const rows: TopWalletRow[] = allWallets.map((w) => {
      const score =
        clusterScoreByAddr.get(w.wallet_address) ??
        Math.max(0, walletScore(w));
      return {
        wallet_address: w.wallet_address,
        score: Math.round(score * 1e6) / 1e6,
        cluster_id: walletToClusterId.get(w.wallet_address) ?? w.cluster_id ?? "",
        historical_ev: w.historical_ev,
        total_trades: w.total_trades,
        active: w.active,
      };
    });

    rows.sort((a, b) => b.score - a.score);
    const wallets = rows.slice(0, limit);

    res.json({ wallets });
  } catch (err) {
    console.error("[dashboard] top-wallets error:", err);
    res.status(500).json({
      wallets: [],
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
