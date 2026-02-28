/**
 * Execution Engine (TypeScript).
 * Responsibilities: place order, confirm fill, handle partial fills, retry on failure,
 * track position, execute exit logic, log slippage.
 * If execution fails → disable trading for that market.
 */

import { connectDb, COLL, type ExecutedTradeDoc } from "@kig/polymarket-db";

const MAX_RETRIES = 3;

export interface OrderRequest {
  marketId: string;
  side: "UP" | "DOWN";
  size: number;
  limitPrice?: number;
}

export interface ExecutionResult {
  success: boolean;
  filledSize: number;
  entryPrice: number;
  slippageBps: number;
  disabledMarket: boolean;
  error?: string;
}

/**
 * Placeholder: in production call Polymarket API to place order.
 * On failure, mark market as disabled for this run.
 */
export async function placeOrder(
  _request: OrderRequest
): Promise<ExecutionResult> {
  // TODO: Polymarket order API
  return {
    success: false,
    filledSize: 0,
    entryPrice: 0,
    slippageBps: 0,
    disabledMarket: false,
    error: "Not implemented",
  };
}

export async function logExecutedTrade(doc: Omit<ExecutedTradeDoc, "_id">): Promise<void> {
  const db = await connectDb();
  await db.collection(COLL.executed_trades).insertOne(doc as ExecutedTradeDoc);
}

export { MAX_RETRIES };

import { startHealthServer } from "./health.js";
startHealthServer("execution-engine");
