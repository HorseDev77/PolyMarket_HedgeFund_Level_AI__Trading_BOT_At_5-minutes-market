/**
 * Predict P(Continuation) from feature vector using trained model.
 */

import type { FeatureVector, MomentumOutput } from "../types.js";
import type { TrainedModel } from "./train.js";
import { trainMomentumModel } from "./train.js";

let defaultModel: TrainedModel | null = null;

/**
 * Set the model to use for prediction (e.g. after load from disk).
 */
export function setMomentumModel(model: TrainedModel): void {
  defaultModel = model;
}

/**
 * Get current model (for persistence).
 */
export function getMomentumModel(): TrainedModel | null {
  return defaultModel;
}

/**
 * Raw score in (-inf, +inf) from linear combination. Clamp to [0,1] for probability.
 */
function rawScore(features: FeatureVector, model: TrainedModel): number {
  let s = model.intercept;
  for (let i = 0; i < model.weights.length && i < features.length; i++) {
    s += model.weights[i] * features[i];
  }
  return s;
}

/**
 * Sigmoid for logistic-style probability.
 */
function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/**
 * Predict P(Continuation) from feature vector.
 * Uses default model if set; otherwise returns 0.5 (neutral).
 */
export function momentumModel(features: FeatureVector): number {
  const model = defaultModel;
  if (!model) return 0.5;
  const raw = rawScore(features, model);
  return sigmoid(raw);
}

/**
 * Full output: score + optional signal label.
 */
export function predictMomentum(features: FeatureVector): MomentumOutput {
  const momentumScore = momentumModel(features);
  let signal: MomentumOutput["signal"];
  if (momentumScore > 0.6) signal = "Strong Bullish Continuation";
  else if (momentumScore < 0.4) signal = "Strong Bearish Continuation";
  else signal = "Neutral / No Edge";
  return { momentumScore, signal };
}

/**
 * Train on (features, labels) and set the resulting model as default for predictions.
 */
export function trainAndSetMomentumModel(
  featureMatrix: FeatureVector[],
  labels: number[]
): TrainedModel {
  const model = trainMomentumModel(featureMatrix, labels);
  setMomentumModel(model);
  return model;
}
