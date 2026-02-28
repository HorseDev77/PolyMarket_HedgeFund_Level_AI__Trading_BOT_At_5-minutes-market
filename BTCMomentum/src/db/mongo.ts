/**
 * MongoDB connection and storage for study data and prediction results.
 * Uses MONGODB_URI env (default: mongodb://localhost:27017) and database name btcmomentum.
 */

import { MongoClient, type Collection, type Db } from "mongodb";
import type { PriceSeries, VolumeSeries, TradeData, FeatureVector } from "../types.js";
import type { StudyDataDoc, PredictionResultDoc } from "./types.js";

const DEFAULT_URI = "mongodb://localhost:27017";
const DB_NAME = "btcmomentum";
const STUDY_COLLECTION = "study_data";
const PREDICTIONS_COLLECTION = "prediction_results";

let client: MongoClient | null = null;
let db: Db | null = null;

/**
 * Get MongoDB connection URI from env or default.
 */
export function getMongoUri(): string {
  return process.env.MONGODB_URI ?? DEFAULT_URI;
}

/**
 * Connect to MongoDB. Idempotent; safe to call multiple times.
 */
export async function connectDb(): Promise<Db> {
  if (db) return db;
  const uri = getMongoUri();
  client = new MongoClient(uri);
  await client.connect();
  db = client.db(DB_NAME);
  return db;
}

/**
 * Close the MongoDB connection.
 */
export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

function getStudyCollection(): Promise<Collection<StudyDataDoc>> {
  return connectDb().then((d) => d.collection<StudyDataDoc>(STUDY_COLLECTION));
}

function getPredictionsCollection(): Promise<Collection<PredictionResultDoc>> {
  return connectDb().then((d) => d.collection<PredictionResultDoc>(PREDICTIONS_COLLECTION));
}

/**
 * Store study data (price/volume/trade snapshot for a bar at eval time).
 * Timestamp is set to now (UTC).
 */
export async function storeStudyData(doc: {
  barStartAt: Date | string;
  market: string;
  evalTsec: number;
  priceSeries: PriceSeries;
  volumeSeries: VolumeSeries;
  tradeData: TradeData;
  features?: FeatureVector;
}): Promise<void> {
  const col = await getStudyCollection();
  const full: StudyDataDoc = {
    ...doc,
    createdAt: new Date().toISOString(),
  };
  await col.insertOne(full as StudyDataDoc);
}

/**
 * Store a prediction result with timestamp.
 * Timestamp is set to now (UTC) unless provided.
 */
export async function storePredictionResult(doc: {
  timestamp?: Date | string;
  market: string;
  barStartAt: Date | string;
  evalTsec: number;
  momentumScore: number;
  signal: PredictionResultDoc["signal"];
  features?: FeatureVector;
}): Promise<void> {
  const col = await getPredictionsCollection();
  const now = new Date().toISOString();
  const full: PredictionResultDoc = {
    timestamp: doc.timestamp ?? now,
    market: doc.market,
    barStartAt: doc.barStartAt,
    evalTsec: doc.evalTsec,
    momentumScore: doc.momentumScore,
    signal: doc.signal,
    features: doc.features,
    createdAt: now,
  };
  await col.insertOne(full);
}

/**
 * Optional: ensure indexes for common queries (by timestamp, market, barStartAt).
 */
export async function ensureIndexes(): Promise<void> {
  const d = await connectDb();
  await d.collection(STUDY_COLLECTION).createIndex({ barStartAt: -1, market: 1 });
  await d.collection(STUDY_COLLECTION).createIndex({ createdAt: -1 });
  await d.collection(PREDICTIONS_COLLECTION).createIndex({ timestamp: -1 });
  await d.collection(PREDICTIONS_COLLECTION).createIndex({ market: 1, barStartAt: -1 });
  await d.collection(PREDICTIONS_COLLECTION).createIndex({ createdAt: -1 });
}
