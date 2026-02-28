import type { Request, Response } from "express";
import { connectDb, COLL } from "@kig/polymarket-db";
import type { CleanTradeDoc, WalletMasterDoc, WalletClusterDoc } from "@kig/polymarket-db";
import { getCurrentBtcMarketId } from "../current-market.js";

/** Same score formula as wallet-engine reader: used for hot-wallets direction. */
async function loadWalletScoreMap(): Promise<Map<string, number>> {
  const db = await connectDb();
  const masterCol = db.collection<WalletMasterDoc>(COLL.wallet_master);
  const clusterCol = db.collection<WalletClusterDoc>(COLL.wallet_clusters);
  const active = await masterCol.find({ active: true }).toArray();
  const clusters = await clusterCol.find({}).toArray();
  const walletAddressToScore = new Map<string, number>();
  const walletToClusterId = new Map<string, string>();
  for (const c of clusters) {
    for (const addr of c.wallet_addresses) {
      walletToClusterId.set(addr, c.cluster_id);
      walletAddressToScore.set(addr, c.cluster_score);
    }
  }
  for (const w of active) {
    const score =
      w.historical_ev * 0.4 +
      ((w.historical_sharpe + 2) / 4) * 0.25 +
      ((5 - w.avg_entry_minute) / 5) * 0.2 -
      Math.min(1, w.max_drawdown) * 0.15;
    if (!walletToClusterId.has(w.wallet_address)) {
      walletAddressToScore.set(w.wallet_address, Math.max(0, score));
    }
  }
  return walletAddressToScore;
}

export interface HotWalletRow {
  wallet_address: string;
  score: number;
  side: "UP" | "DOWN";
  size: number;
  direction_contribution: number;
}

export async function getHotWallets(_req: Request, res: Response): Promise<void> {
  try {
    const marketId = await getCurrentBtcMarketId();
    if (!marketId) {
      res.json({
        marketId: null,
        weighted_direction_score: 0,
        hotWallets: [],
      });
      return;
    }

    const db = await connectDb();
    const cleanCol = db.collection<CleanTradeDoc>(COLL.clean_trades);
    const trades = await cleanCol
      .find(
        { market_id: marketId, minute_bucket: { $in: [0, 1, 2] } },
        { projection: { wallet_address: 1, side: 1, size: 1 } }
      )
      .toArray();

    const walletAddressToScore = await loadWalletScoreMap();

    let weighted_direction_score = 0;
    const byWallet = new Map<
      string,
      { upSize: number; downSize: number; upContrib: number; downContrib: number }
    >();

    for (const t of trades) {
      const w = walletAddressToScore.get(t.wallet_address) ?? 0;
      if (w <= 0) continue;
      const pos = t.side === "UP" ? 1 : -1;
      weighted_direction_score += w * pos;

      const key = t.wallet_address;
      if (!byWallet.has(key)) {
        byWallet.set(key, { upSize: 0, downSize: 0, upContrib: 0, downContrib: 0 });
      }
      const row = byWallet.get(key)!;
      if (t.side === "UP") {
        row.upSize += t.size;
        row.upContrib += w * t.size;
      } else {
        row.downSize += t.size;
        row.downContrib += w * t.size;
      }
    }

    const hotWallets: HotWalletRow[] = [];
    for (const [wallet_address, r] of byWallet.entries()) {
      const score = walletAddressToScore.get(wallet_address) ?? 0;
      const netContrib = r.upContrib - r.downContrib;
      const netSize = r.upSize - r.downSize;
      const side: "UP" | "DOWN" = netSize >= 0 ? "UP" : "DOWN";
      hotWallets.push({
        wallet_address,
        score,
        side,
        size: Math.abs(netSize),
        direction_contribution: netContrib,
      });
    }
    hotWallets.sort((a, b) => Math.abs(b.direction_contribution) - Math.abs(a.direction_contribution));

    res.json({
      marketId,
      weighted_direction_score: Math.round(weighted_direction_score * 1e6) / 1e6,
      hotWallets,
    });
  } catch (err) {
    console.error("[dashboard] hot-wallets error:", err);
    res.status(500).json({
      marketId: null,
      weighted_direction_score: 0,
      hotWallets: [],
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
