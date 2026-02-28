#!/usr/bin/env python3
"""
Wallet Engine — Offline (Python). Run daily.

Steps:
- Load clean_trades
- Join with final outcomes (from raw_markets)
- Compute per-wallet performance
- Compute rolling metrics
- Detect decay (if rolling_ev < 0.5 * historical_ev → reduce weight; if negative over last N → active = false)
- Perform clustering
- Compute wallet_score_vX
- Update wallet_master, wallet_performance_rolling, wallet_clusters
"""

import os
import sys
from collections import defaultdict
from datetime import datetime
from typing import Any

try:
    from pymongo import MongoClient
except ImportError:
    print("pymongo is required. Install with:", file=sys.stderr)
    print("  python3 -m pip install pymongo", file=sys.stderr)
    print("  (If pip is missing: apt install python3-pip)", file=sys.stderr)
    sys.exit(1)

DB_NAME = "polymarket_btc_bot"
COLL_CLEAN_TRADES = "clean_trades"
COLL_RAW_MARKETS = "raw_markets"
COLL_WALLET_MASTER = "wallet_master"
COLL_WALLET_PERFORMANCE_ROLLING = "wallet_performance_rolling"
COLL_WALLET_CLUSTERS = "wallet_clusters"

ROLLING_WINDOW = 50
DECAY_ROLLING_N = 20
SCORE_VERSION = "v1"
# Process wallets in batches to avoid loading millions of trades into memory (Atlas has no allow_disk_use).
WALLET_BATCH_SIZE = 500


def _date(d: Any) -> datetime:
    if isinstance(d, datetime):
        return d
    if isinstance(d, str):
        return datetime.fromisoformat(d.replace("Z", "+00:00"))
    return datetime.utcnow()


def profit_for_trade(side: str, price: float, size: float, outcome: int) -> float:
    """Profit from a single trade given market outcome (0=DOWN, 1=UP)."""
    if side == "UP":
        return (outcome - price) * size
    else:
        return (price - outcome) * size


def _cluster_band(avg_min: float) -> str:
    if avg_min < 1.5:
        return "early"
    if avg_min < 3.5:
        return "mid"
    return "late"


def _compute_wallet_stats_and_rolling(
    wallet: str,
    trs: list[dict],
    now_iso: str,
) -> tuple[dict, dict]:
    """Given one wallet's trades (with outcome, profit), return (wallet_stat, rolling_doc)."""
    if not trs:
        return {}, {}
    trs_sorted = sorted(trs, key=lambda x: x["timestamp_aligned"])
    profits = [x["profit"] for x in trs_sorted]
    total_profit = sum(profits)
    n = len(profits)
    mean_p = total_profit / n
    variance = sum((p - mean_p) ** 2 for p in profits) / n if n > 1 else 0.0
    std_p = variance ** 0.5 if variance > 0 else 0.0
    historical_sharpe = (mean_p / std_p) if std_p > 0 else 0.0
    avg_entry_minute = sum(t["minute_bucket"] for t in trs_sorted) / len(trs_sorted)
    cum, peak, max_dd = 0.0, 0.0, 0.0
    for t in trs_sorted:
        cum += t["profit"]
        peak = max(peak, cum)
        max_dd = max(max_dd, peak - cum)
    first_seen = min(t["timestamp_aligned"] for t in trs_sorted)

    last_n = trs_sorted[-ROLLING_WINDOW:] if len(trs_sorted) >= ROLLING_WINDOW else trs_sorted
    last_decay_n = trs_sorted[-DECAY_ROLLING_N:] if len(trs_sorted) >= DECAY_ROLLING_N else trs_sorted
    if not last_n:
        rolling_ev, rolling_sharpe = 0.0, 0.0
    else:
        r_profits = [t["profit"] for t in last_n]
        rolling_ev = sum(r_profits) / len(r_profits)
        r_var = sum((p - rolling_ev) ** 2 for p in r_profits) / len(r_profits) if len(r_profits) > 1 else 0.0
        r_std = r_var ** 0.5 if r_var > 0 else 0.0
        rolling_sharpe = (rolling_ev / r_std) if r_std > 0 else 0.0
    decay_flag = (
        rolling_ev < 0.5 * mean_p
        or (last_decay_n and sum(t["profit"] for t in last_decay_n) < 0)
    )
    recent_profit = sum(t["profit"] for t in last_decay_n) if last_decay_n else 0.0
    active = not (decay_flag and recent_profit < 0)

    st = {
        "first_seen": first_seen,
        "total_trades": n,
        "total_profit": total_profit,
        "historical_ev": mean_p,
        "historical_sharpe": historical_sharpe,
        "avg_entry_minute": round(avg_entry_minute, 4),
        "max_drawdown": round(max_dd, 6),
        "active": active,
    }
    rolling_doc = {
        "wallet_address": wallet,
        "rolling_window_size": ROLLING_WINDOW,
        "rolling_ev": round(rolling_ev, 6),
        "rolling_sharpe": round(rolling_sharpe, 4),
        "last_n_trades": len(last_n),
        "decay_flag": decay_flag,
        "calculated_at": now_iso,
    }
    return st, rolling_doc


def main() -> None:
    mongo_uri = os.environ.get("MONGODB_URI", "mongodb+srv://onlybitcoin:kig020829@cluster0.9koasrn.mongodb.net/?appName=Cluster0")
    client = MongoClient(mongo_uri)
    db = client[DB_NAME]
    clean_col = db[COLL_CLEAN_TRADES]
    markets_col = db[COLL_RAW_MARKETS]

    print(f"Wallet engine daily run — connect to {mongo_uri} db {DB_NAME}")

    # 1. Load resolved markets with outcome
    resolved = {m["market_id"]: m["outcome"] for m in markets_col.find(
        {"resolved": True, "outcome": {"$in": [0, 1]}},
        {"market_id": 1, "outcome": 1}
    )}
    print(f"Resolved markets with outcome: {len(resolved)}")

    # 2. Process wallets in batches to avoid loading millions of trades (no allow_disk_use on Atlas).
    resolved_ids = list(resolved.keys())
    now_iso = datetime.utcnow().isoformat() + "Z"
    projection = {"market_id": 1, "wallet_address": 1, "side": 1, "price": 1, "size": 1, "minute_bucket": 1, "timestamp_aligned": 1}

    all_wallets = list(clean_col.distinct("wallet_address", {"market_id": {"$in": resolved_ids}}))
    print(f"Wallets with trades in resolved markets: {len(all_wallets)}")

    wallet_stats: dict[str, dict] = {}
    master_docs: list[dict] = []
    rolling_docs: list[dict] = []
    total_trades_processed = 0

    for i in range(0, len(all_wallets), WALLET_BATCH_SIZE):
        chunk = all_wallets[i : i + WALLET_BATCH_SIZE]
        raw_batch = list(
            clean_col.find(
                {"wallet_address": {"$in": chunk}, "market_id": {"$in": resolved_ids}},
                projection,
            )
        )
        total_trades_processed += len(raw_batch)
        # Join outcome & profit, then sort by (wallet, time)
        rows = []
        for t in raw_batch:
            mid = t.get("market_id")
            outcome = resolved.get(mid)
            if outcome is None:
                continue
            rows.append({
                "market_id": mid,
                "wallet_address": t["wallet_address"],
                "side": t["side"],
                "price": float(t["price"]),
                "size": float(t["size"]),
                "minute_bucket": int(t.get("minute_bucket", 0)),
                "timestamp_aligned": t["timestamp_aligned"],
                "outcome": outcome,
                "profit": profit_for_trade(t["side"], float(t["price"]), float(t["size"]), outcome),
            })
        rows.sort(key=lambda x: (x["wallet_address"], x["timestamp_aligned"] or ""))

        # Group by wallet within this batch
        batch_trades: dict[str, list[dict]] = defaultdict(list)
        for r in rows:
            batch_trades[r["wallet_address"]].append(r)

        for wallet in chunk:
            trs = batch_trades.get(wallet, [])
            if not trs:
                continue
            st, rolling_doc = _compute_wallet_stats_and_rolling(wallet, trs, now_iso)
            wallet_stats[wallet] = st
            band = _cluster_band(st["avg_entry_minute"])
            master_docs.append({
                "wallet_address": wallet,
                "first_seen": st["first_seen"],
                "total_trades": st["total_trades"],
                "total_profit": round(st["total_profit"], 6),
                "historical_ev": round(st["historical_ev"], 6),
                "historical_sharpe": round(st["historical_sharpe"], 4),
                "avg_entry_minute": st["avg_entry_minute"],
                "max_drawdown": st["max_drawdown"],
                "cluster_id": band,
                "active": st["active"],
                "score_version": SCORE_VERSION,
                "updated_at": now_iso,
            })
            rolling_docs.append(rolling_doc)

        if (i + WALLET_BATCH_SIZE) % 5000 == 0 or i + WALLET_BATCH_SIZE >= len(all_wallets):
            print(f"  Processed {min(i + WALLET_BATCH_SIZE, len(all_wallets))}/{len(all_wallets)} wallets, {total_trades_processed} trades so far")

    print(f"Trades with resolved outcome: {total_trades_processed}")

    # 3. Clustering from wallet_stats (early / mid / late)
    by_cluster: dict[str, list[str]] = defaultdict(list)
    for wallet, st in wallet_stats.items():
        by_cluster[_cluster_band(st["avg_entry_minute"])].append(wallet)
    cluster_score_by_band = {}
    for band, addrs in by_cluster.items():
        evs = [wallet_stats[a]["historical_ev"] for a in addrs]
        cluster_score_by_band[band] = sum(evs) / len(evs) if evs else 0.0
    cluster_docs = [
        {
            "cluster_id": cid,
            "wallet_addresses": addrs,
            "cluster_score": round(cluster_score_by_band[cid], 6),
            "created_at": now_iso,
        }
        for cid, addrs in by_cluster.items()
    ]

    # 4. Upsert
    master_col = db[COLL_WALLET_MASTER]
    rolling_col = db[COLL_WALLET_PERFORMANCE_ROLLING]
    clusters_col = db[COLL_WALLET_CLUSTERS]

    for doc in master_docs:
        master_col.update_one(
            {"wallet_address": doc["wallet_address"]},
            {"$set": doc},
            upsert=True,
        )
    print(f"Upserted wallet_master: {len(master_docs)}")

    for doc in rolling_docs:
        rolling_col.update_one(
            {"wallet_address": doc["wallet_address"]},
            {"$set": doc},
            upsert=True,
        )
    print(f"Upserted wallet_performance_rolling: {len(rolling_docs)}")

    for doc in cluster_docs:
        clusters_col.update_one(
            {"cluster_id": doc["cluster_id"]},
            {"$set": doc},
            upsert=True,
        )
    print(f"Upserted wallet_clusters: {len(cluster_docs)}")

    print("Wallet engine daily run complete.")


if __name__ == "__main__":
    main()
    sys.exit(0)
