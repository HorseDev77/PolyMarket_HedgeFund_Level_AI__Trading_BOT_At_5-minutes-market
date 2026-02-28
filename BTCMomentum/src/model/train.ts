/**
 * Train momentum model: (features, continuation label) → serializable model.
 * Logistic regression via gradient descent (binary cross-entropy).
 */

import type { FeatureVector } from "../types.js";

export interface TrainedModel {
  /** Model version / type for load/save. */
  type: "logistic" | "stub";
  /** Weights for linear combination (9 features). */
  weights: number[];
  intercept: number;
  /** Training metadata (optional). */
  epochs?: number;
  finalLoss?: number;
}

const FEATURE_DIM = 9;
const MAX_EPOCHS = 2000;
const LEARNING_RATE = 0.1;
const TOL = 1e-6;

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
}

/**
 * Train on (feature vectors, continuation labels).
 * Label 1 = continuation (same direction at 5-min close), 0 = reversal.
 */
export function trainMomentumModel(
  featureMatrix: FeatureVector[],
  labels: number[]
): TrainedModel {
  if (featureMatrix.length === 0 || featureMatrix.length !== labels.length) {
    return {
      type: "stub",
      weights: new Array(FEATURE_DIM).fill(0),
      intercept: 0.5,
    };
  }

  const n = featureMatrix.length;
  let weights = new Array(FEATURE_DIM).fill(0);
  let intercept = 0;
  let prevLoss = Infinity;

  for (let epoch = 0; epoch < MAX_EPOCHS; epoch++) {
    let loss = 0;
    const gradW = new Array(FEATURE_DIM).fill(0);
    let gradB = 0;

    for (let i = 0; i < n; i++) {
      const x = featureMatrix[i];
      const y = labels[i];
      let z = intercept;
      for (let j = 0; j < FEATURE_DIM && j < x.length; j++) z += weights[j] * x[j];
      const p = sigmoid(z);
      const err = p - y;
      loss += y * Math.log(p + 1e-15) + (1 - y) * Math.log(1 - p + 1e-15);
      gradB += err;
      for (let j = 0; j < FEATURE_DIM && j < x.length; j++) gradW[j] += err * x[j];
    }

    loss = -loss / n;
    if (Math.abs(prevLoss - loss) < TOL) break;
    prevLoss = loss;

    intercept -= (LEARNING_RATE * gradB) / n;
    for (let j = 0; j < FEATURE_DIM; j++) weights[j] -= (LEARNING_RATE * gradW[j]) / n;
  }

  return {
    type: "logistic",
    weights,
    intercept,
    epochs: MAX_EPOCHS,
    finalLoss: prevLoss,
  };
}
