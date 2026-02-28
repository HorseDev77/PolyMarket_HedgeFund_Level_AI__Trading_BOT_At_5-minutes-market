/**
 * Failure Protection — if any critical data missing → trading disabled automatically.
 * Never trade blind.
 */

import { isDbReachable } from "@kig/polymarket-db";

export interface TradingGateStatus {
  allowed: boolean;
  reasons: string[];
}

const MAX_LATENCY_MS = 300;

/**
 * Check all conditions required for trading.
 * If any fail, trading is disabled.
 */
export async function checkTradingGate(options: {
  hasBtcFeed: boolean;
  walletCount?: number;
  hasActiveWalletModel: boolean;
  hasActiveMomentumModel: boolean;
  hasActiveEnsembleModel: boolean;
  minActiveWallets?: number;
}): Promise<TradingGateStatus> {
  const reasons: string[] = [];
  const {
    hasBtcFeed,
    walletCount = 0,
    hasActiveWalletModel,
    hasActiveMomentumModel,
    hasActiveEnsembleModel,
    minActiveWallets = 1,
  } = options;

  const dbOk = await isDbReachable();
  if (!dbOk) reasons.push("MongoDB unreachable");

  if (!hasBtcFeed) reasons.push("No BTC feed");
  if (walletCount < minActiveWallets) reasons.push("No wallet DB / no active wallets");
  if (!hasActiveWalletModel) reasons.push("Wallet model not loaded");
  if (!hasActiveMomentumModel) reasons.push("Momentum model not loaded");
  if (!hasActiveEnsembleModel) reasons.push("Ensemble model not loaded");

  return {
    allowed: reasons.length === 0,
    reasons,
  };
}

export { MAX_LATENCY_MS };
