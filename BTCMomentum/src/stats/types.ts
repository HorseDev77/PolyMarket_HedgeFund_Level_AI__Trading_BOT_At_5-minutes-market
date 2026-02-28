/**
 * Config for rolling / historical stats.
 */

export interface StatsConfig {
  /** Lookback for 2-min returns std (e.g. 30 days in number of 2-min bars). */
  twoMinReturnsLookback?: number;
  /** Lookback for "same window" avg volume (e.g. number of 2-min windows). */
  avgVolumeLookback?: number;
  /** Short-term vol window (e.g. 1–2h in bars). */
  shortTermVolBars?: number;
  /** Long-term vol window (e.g. 5–20 days in bars). */
  longTermVolBars?: number;
}

/** Input data to compute historical stats from rolling series. */
export interface HistoricalStatsInput {
  /** Past 2-min returns (e.g. rolling 30 days of 2-min bars). */
  twoMinReturns?: number[];
  /** Past 2-min total volumes (same count as twoMinReturns for same-window avg). */
  twoMinVolumes?: number[];
  /** Recent returns for short-term vol (e.g. 1–2h). */
  shortTermReturns?: number[];
  /** Older returns for long-term vol (e.g. 5–20 days). */
  longTermReturns?: number[];
}
