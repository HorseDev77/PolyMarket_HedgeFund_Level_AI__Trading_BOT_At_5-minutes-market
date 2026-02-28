/**
 * Save/load trained model (e.g. JSON).
 */

import type { TrainedModel } from "./train.js";
import * as fs from "fs";
import * as path from "path";

export function saveModel(model: TrainedModel, filePath: string): void {
  const dir = path.dirname(filePath);
  if (dir && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(model, null, 2), "utf8");
}

export function loadModel(filePath: string): TrainedModel {
  const raw = fs.readFileSync(filePath, "utf8");
  const obj = JSON.parse(raw) as TrainedModel;
  if (!obj.type || !Array.isArray(obj.weights)) {
    throw new Error("Invalid model file: missing type or weights");
  }
  return obj;
}
