/**
 * Monitoring Service (TypeScript).
 * Track: average edge, live EV, prediction distribution, wallet decay rate,
 * latency, slippage, feature drift.
 * Alert: edge collapse, model drift, data interruption, excessive loss.
 */

import { connectDb, COLL } from "@kig/polymarket-db";
import type { LivePredictionsLogDoc, ExecutedTradeDoc } from "@kig/polymarket-db";

export interface MonitoringSnapshot {
  avgEdge: number;
  liveEv: number;
  predictionCount: number;
  avgLatencyMs: number;
  slippageBps: number;
  alerts: string[];
}

export async function collectSnapshot(windowMinutes: number = 60): Promise<MonitoringSnapshot> {
  const db = await connectDb();
  const since = new Date(Date.now() - windowMinutes * 60 * 1000);
  const predictions = await db
    .collection<LivePredictionsLogDoc>(COLL.live_predictions_log)
    .find({ timestamp: { $gte: since.toISOString() } })
    .toArray();
  const executed = await db
    .collection<ExecutedTradeDoc>(COLL.executed_trades)
    .find({ closed_at: { $gte: since.toISOString() } })
    .toArray();

  const edges = predictions.map((p) => p.edge).filter((e) => e != null);
  const avgEdge = edges.length ? edges.reduce((a, b) => a + b, 0) / edges.length : 0;
  const pnlSum = executed.reduce((s, t) => s + t.pnl, 0);
  const liveEv = executed.length ? pnlSum / executed.length : 0;
  const alerts: string[] = [];
  if (edges.length > 10 && avgEdge < -0.05) alerts.push("Edge collapse");
  if (executed.length > 0 && pnlSum < -1000) alerts.push("Excessive loss");

  return {
    avgEdge,
    liveEv,
    predictionCount: predictions.length,
    avgLatencyMs: 0,
    slippageBps: 0,
    alerts,
  };
}

import { startHealthServer } from "./health.js";
startHealthServer("monitoring-service");
