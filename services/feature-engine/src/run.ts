/**
 * Feature engine runner — keeps process alive for PM2; can run offline feature build on a schedule.
 */

import { startHealthServer } from "./health.js";

startHealthServer("feature-engine");

const INTERVAL_MS = 5 * 60 * 1000; // 5 min

async function tick(): Promise<void> {
  // Placeholder: offline feature builder would query clean_trades + outcomes and write market_features_minute2
  // await buildOfflineFeatures();
}

async function loop(): Promise<void> {
  while (true) {
    try {
      await tick();
    } catch (err) {
      console.error("[feature-engine] Error:", err);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

loop().catch((e) => {
  console.error(e);
  process.exit(1);
});
