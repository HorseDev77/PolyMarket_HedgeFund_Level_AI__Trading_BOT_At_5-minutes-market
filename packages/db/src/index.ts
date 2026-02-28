/**
 * Shared DB package — polymarket_btc_bot schema, connection, indexes.
 */

export * from "./schema.js";
export { connectDb, closeDb, getMongoUri, isDbReachable } from "./connection.js";
export { ensureIndexes } from "./indexes.js";
export { getActiveModel, getActiveModels } from "./model-registry.js";
export type { ActiveModel, ModelType } from "./model-registry.js";
