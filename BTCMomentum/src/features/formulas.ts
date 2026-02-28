/**
 * Pure formulas for the 9 momentum features.
 * All use guards (1e-8) to avoid division by zero.
 */

/**
 * Raw early return: R_0t = (P(t) - P(0)) / P(0)
 */
export function rawEarlyReturn(P0: number, Pt: number): number {
  if (P0 <= 0) return 0;
  return (Pt - P0) / P0;
}

/**
 * Sub-interval return: R_{t-60,t} = (P(t) - P(t-60)) / P(t-60)
 * Returns 0 if t < 60 or P(t-60) invalid.
 */
export function subIntervalReturn(Pt_60: number, Pt: number): number {
  if (Pt_60 <= 0 || !Number.isFinite(Pt_60)) return 0;
  return (Pt - Pt_60) / Pt_60;
}

/**
 * R_{0,t-60} = (P(t-60) - P(0)) / P(0)
 */
export function earlyReturn0To60(P0: number, Pt_60: number): number {
  if (P0 <= 0) return 0;
  return (Pt_60 - P0) / P0;
}

/**
 * Acceleration = R_{t-60,t} - R_{0,t-60}
 */
export function acceleration(R_60t: number, R_0_60: number): number {
  return R_60t - R_0_60;
}

/**
 * Z = R_0t / sigma_2min. Returns 0 if sigma <= 0.
 */
export function returnZScore(R_0t: number, sigma2min: number): number {
  if (sigma2min <= 0 || !Number.isFinite(sigma2min)) return 0;
  return R_0t / sigma2min;
}

/**
 * Pullback ratio: Pullback / Impulse.
 * Bullish (R_0t >= 0): impulse = High - P0, pullback = High - Pt.
 * Bearish (R_0t < 0): impulse = P0 - Low, pullback = Pt - Low.
 */
export function pullbackRatio(
  R_0t: number,
  P0: number,
  Pt: number,
  High: number,
  Low: number
): number {
  const eps = 1e-8;
  if (R_0t >= 0) {
    const impulse = High - P0;
    const pullback = High - Pt;
    return pullback / (Math.abs(impulse) + eps);
  } else {
    const impulse = P0 - Low;
    const pullback = Pt - Low;
    return pullback / (Math.abs(impulse) + eps);
  }
}

/**
 * Close position in range: (P(t) - Low) / (High - Low)
 */
export function closePositionInRange(Pt: number, High: number, Low: number): number {
  const range = High - Low;
  if (range <= 0 || !Number.isFinite(range)) return 0.5;
  return (Pt - Low) / range;
}

/**
 * Aggressive flow imbalance: (AggBuy - AggSell) / (AggBuy + AggSell)
 */
export function aggImbalance(aggBuyVol: number, aggSellVol: number): number {
  const total = aggBuyVol + aggSellVol;
  if (total <= 0) return 0;
  return (aggBuyVol - aggSellVol) / total;
}

/**
 * Volume ratio: Volume_0t / avgVolumeSameWindow
 */
export function volRatio(volume0t: number, avgVolumeSameWindow: number): number {
  if (avgVolumeSameWindow <= 0) return 1;
  return volume0t / avgVolumeSameWindow;
}

/**
 * Efficiency = |P(t) - P(0)| / sum(|P(i) - P(i-1)|)
 */
export function efficiency(priceSeries: number[]): number {
  if (priceSeries.length < 2) return 0;
  const P0 = priceSeries[0];
  const Pt = priceSeries[priceSeries.length - 1];
  let totalPath = 0;
  for (let i = 1; i < priceSeries.length; i++) {
    totalPath += Math.abs(priceSeries[i] - priceSeries[i - 1]);
  }
  if (totalPath <= 0) return 0;
  return Math.abs(Pt - P0) / totalPath;
}

/**
 * Regime = shortTermVol / longTermVol
 */
export function regime(shortTermVol: number, longTermVol: number): number {
  if (longTermVol <= 0) return 1;
  return shortTermVol / longTermVol;
}
