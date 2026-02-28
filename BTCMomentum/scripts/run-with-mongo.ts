#!/usr/bin/env npx tsx
/**
 * Connect to MongoDB, ensure indexes, run one momentum evaluation and store study data + prediction with timestamp.
 * Requires MongoDB running (e.g. docker run -p 27017:27017 mongo:7) or set MONGODB_URI.
 */

import {
  connectDb,
  closeDb,
  ensureIndexes,
  evaluateAndStore,
  getHistoricalStats,
} from "../src/index.js";

async function main() {
  console.log("BTCMomentum — setup and run with MongoDB\n");

  const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
  console.log("MongoDB URI:", uri.replace(/\/\/[^@]+@/, "//***@"));

  try {
    await connectDb();
    console.log("Connected to MongoDB.\n");

    await ensureIndexes();
    console.log("Indexes ensured.\n");

    // Synthetic 2.5 min of data (150 points at 1/sec)
    const barStartAt = new Date();
    const priceSeries: number[] = [100];
    const volumeSeries: number[] = [10];
    for (let i = 1; i < 150; i++) {
      const ret = 0.001 * (Math.random() - 0.45);
      priceSeries.push(priceSeries[i - 1] * (1 + ret));
      volumeSeries.push(10 + Math.random() * 10);
    }
    const tradeData = { aggBuyVol: 800, aggSellVol: 600 };
    const historicalStats = getHistoricalStats();

    const { momentumScore, signal } = await evaluateAndStore({
      barStartAt,
      market: "btc",
      evalTsec: 150,
      priceSeries,
      volumeSeries,
      tradeData,
      historicalStats,
      storeStudy: true,
      storePrediction: true,
    });

    console.log("Stored study data and prediction result (with timestamp).");
    console.log("MomentumScore:", momentumScore.toFixed(4));
    console.log("Signal:", signal);
    console.log("\nDone.");
  } catch (e) {
    console.error("Error:", e instanceof Error ? e.message : e);
    process.exit(1);
  } finally {
    await closeDb();
  }
}

main();
