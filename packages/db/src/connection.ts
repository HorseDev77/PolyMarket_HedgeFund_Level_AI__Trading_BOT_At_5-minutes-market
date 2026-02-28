/**
 * Single MongoDB connection for polymarket_btc_bot.
 * Used by all services. System must be restart-safe; DB is source of truth.
 */

import { MongoClient, type Db } from "mongodb";
import { DB_NAME } from "./schema.js";

const DEFAULT_URI = "mongodb+srv://onlybitcoin:kig020829@cluster0.9koasrn.mongodb.net/?appName=Cluster0";

let client: MongoClient | null = null;
let db: Db | null = null;

export function getMongoUri(): string {
  return process.env.MONGODB_URI ?? DEFAULT_URI;
}

export async function connectDb(): Promise<Db> {
  if (db) return db;
  const uri = getMongoUri();
  client = new MongoClient(uri);
  await client.connect();
  db = client.db(DB_NAME);
  return db;
}

export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

export async function isDbReachable(): Promise<boolean> {
  try {
    const d = await connectDb();
    await d.admin().ping();
    return true;
  } catch {
    return false;
  }
}
