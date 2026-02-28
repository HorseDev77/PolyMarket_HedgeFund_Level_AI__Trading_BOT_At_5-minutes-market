/**
 * Model registry — read active models. One active version per model_type.
 */

import { connectDb } from "./connection.js";
import { COLL, type ModelsRegistryDoc } from "./schema.js";

export type ModelType = "wallet" | "momentum" | "ensemble";

export interface ActiveModel {
  model_name: string;
  model_version: string;
  model_type: ModelType;
  feature_version: string;
  file_path: string;
  metrics: ModelsRegistryDoc["metrics"];
}

export async function getActiveModel(
  modelType: ModelType
): Promise<ActiveModel | null> {
  const db = await connectDb();
  const doc = await db
    .collection<ModelsRegistryDoc>(COLL.models_registry)
    .findOne({ model_type: modelType, active: true });
  if (!doc) return null;
  return {
    model_name: doc.model_name,
    model_version: doc.model_version,
    model_type: doc.model_type,
    feature_version: doc.feature_version,
    file_path: doc.file_path,
    metrics: doc.metrics,
  };
}

export async function getActiveModels(): Promise<ActiveModel[]> {
  const db = await connectDb();
  const cursor = db
    .collection<ModelsRegistryDoc>(COLL.models_registry)
    .find({ active: true });
  const out: ActiveModel[] = [];
  for await (const doc of cursor) {
    out.push({
      model_name: doc.model_name,
      model_version: doc.model_version,
      model_type: doc.model_type,
      feature_version: doc.feature_version,
      file_path: doc.file_path,
      metrics: doc.metrics,
    });
  }
  return out;
}
