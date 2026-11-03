/**
 * On-device Crop Scanner inference engine (Browser only).
 *
 * Requirements:
 * - Load model once from `/models/crop-v1/model.json` and cache in module scope.
 * - Dynamic import of `@tensorflow/tfjs` to keep initial bundle lean.
 * - Execute all tensor operations within `tf.tidy(...)` to prevent GPU/RAM memory leaks.
 * - Return top 3 predictions with integer basis points `confidenceBp` (0..10000).
 * - Mark result as `uncertain` if top class is "unknown" or confidence < minConfidenceBp (default 7000 bp).
 * - Reuses file validation and image resizing from `lib/uploads/image-client.ts`.
 */

import type { ScannerInferenceResult, ScannerPrediction } from "./types";
import { checkImageFile, resizeImage, type FileCheckFailure } from "@/lib/uploads/image-client";
import { cropAndPreprocessRgba, preprocessCanvasElement, MODEL_INPUT_SIZE } from "./preprocess";

export const DEFAULT_CONFIDENCE_THRESHOLD_BP = 7000; // 70.00%
export const MODEL_BASE_PATH = "/models/crop-v1";

export interface PredictableModel {
  predict(input: unknown): unknown;
  dispose?(): void;
}

// Module-level caches
let cachedModel: PredictableModel | null = null;
let cachedLabels: string[] | null = null;
let modelLoadingPromise: Promise<PredictableModel> | null = null;

export { checkImageFile, resizeImage, cropAndPreprocessRgba, type FileCheckFailure };

/**
 * Loads the labels array from `/models/crop-v1/labels.json`.
 */
export async function loadScannerLabels(basePath = MODEL_BASE_PATH): Promise<string[]> {
  if (cachedLabels) return cachedLabels;

  const res = await fetch(`${basePath}/labels.json`);
  if (!res.ok) {
    throw new Error(`Failed to load scanner labels (${res.status} ${res.statusText})`);
  }
  const data = (await res.json()) as { classes?: string[]; classMap?: Record<string, string> };
  cachedLabels = Array.isArray(data.classes) ? data.classes : Object.values(data.classMap ?? {});
  return cachedLabels;
}

/**
 * Dynamically imports TensorFlow.js and loads the graph/layers model once.
 */
export async function loadScannerModel(basePath = MODEL_BASE_PATH): Promise<PredictableModel> {
  if (cachedModel) return cachedModel;
  if (modelLoadingPromise) return modelLoadingPromise;

  modelLoadingPromise = (async () => {
    // Dynamic import to isolate @tensorflow/tfjs to scanner routes only
    const tf = await import("@tensorflow/tfjs");

    const modelUrl = `${basePath}/model.json`;
    let loaded: PredictableModel;
    try {
      // Try loading as GraphModel first (quantized graph export from Colab)
      loaded = (await tf.loadGraphModel(modelUrl)) as unknown as PredictableModel;
    } catch {
      // Fallback to LayersModel if saved in layers format
      loaded = (await tf.loadLayersModel(modelUrl)) as unknown as PredictableModel;
    }

    // Warm-up run with zero tensor to initialize WebGL/WASM shaders
    tf.tidy(() => {
      const dummy = tf.zeros([1, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, 3]);
      loaded.predict(dummy);
    });

    cachedModel = loaded;
    return cachedModel;
  })();

  return modelLoadingPromise;
}

/**
 * Classifies a preprocessed Float32Array RGB input tensor (shape [224, 224, 3], range [-1, 1]).
 * Pure logic wrapped around TensorFlow.js tensor lifecycle.
 */
export async function classifyPreprocessedArray(
  preprocessedRgb: Float32Array,
  labels: string[],
  model: PredictableModel,
  minConfidenceBp = DEFAULT_CONFIDENCE_THRESHOLD_BP
): Promise<ScannerInferenceResult> {
  const tf = await import("@tensorflow/tfjs");

  const rawProbabilities = tf.tidy(() => {
    const inputTensor = tf.tensor4d(preprocessedRgb, [1, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, 3], "float32");
    const outputTensor = model.predict(inputTensor) as { squeeze: () => { dataSync: () => Float32Array } };
    // Squeeze batch dimension [1, num_classes] -> [num_classes]
    return outputTensor.squeeze().dataSync();
  });

  const probs = Array.from(rawProbabilities);

  // Map to predictions and sort descending
  const indexed: ScannerPrediction[] = probs.map((prob, idx) => ({
    classId: labels[idx] ?? `class_${idx}`,
    confidenceBp: Math.min(10000, Math.max(0, Math.round(prob * 10000))),
  }));

  indexed.sort((a, b) => b.confidenceBp - a.confidenceBp);

  const top3 = indexed.slice(0, 3);
  const top = top3[0] ?? { classId: "unknown", confidenceBp: 0 };

  const isUnknown = top.classId === "unknown";
  const isBelowThreshold = top.confidenceBp < minConfidenceBp;
  const uncertain = isUnknown || isBelowThreshold;

  return {
    topClassId: top.classId,
    topConfidenceBp: top.confidenceBp,
    predictions: top3,
    uncertain,
    reason: isUnknown ? "unknown_class" : isBelowThreshold ? "low_confidence" : undefined,
  };
}

/**
 * High-level browser inference: Takes an HTMLImageElement or HTMLCanvasElement,
 * preprocesses to [224, 224, 3] with [-1, 1] scaling, and runs inference.
 */
export async function diagnoseLeafImage(
  imageElement: HTMLImageElement | HTMLCanvasElement,
  minConfidenceBp = DEFAULT_CONFIDENCE_THRESHOLD_BP
): Promise<ScannerInferenceResult> {
  const [model, labels] = await Promise.all([
    loadScannerModel(),
    loadScannerLabels(),
  ]);

  let preprocessedRgb: Float32Array;

  if (imageElement instanceof HTMLCanvasElement) {
    preprocessedRgb = preprocessCanvasElement(imageElement);
  } else {
    // Draw HTMLImageElement onto a temporary offscreen canvas
    const canvas = document.createElement("canvas");
    canvas.width = imageElement.naturalWidth || imageElement.width;
    canvas.height = imageElement.naturalHeight || imageElement.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not create 2D canvas context");
    ctx.drawImage(imageElement, 0, 0);
    preprocessedRgb = preprocessCanvasElement(canvas);
  }

  return classifyPreprocessedArray(preprocessedRgb, labels, model, minConfidenceBp);
}

/**
 * Resets the in-memory cached model and labels (useful for test isolation).
 */
export function resetScannerCache(): void {
  if (cachedModel && typeof cachedModel.dispose === "function") {
    try {
      cachedModel.dispose();
    } catch {
      // ignore
    }
  }
  cachedModel = null;
  cachedLabels = null;
  modelLoadingPromise = null;
}
