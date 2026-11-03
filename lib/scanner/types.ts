/**
 * Scanner Types (M6.2 own model, v0.8.0).
 *
 * Placed in `lib/scanner/types.ts` per standing rules (lib/types.ts is protected).
 */

export interface ScannerPrediction {
  classId: string;
  confidenceBp: number; // integer basis points: 0 to 10000 (e.g. 7500 = 75.00%)
}

export interface ScannerInferenceResult {
  topClassId: string;
  topConfidenceBp: number;
  predictions: ScannerPrediction[]; // top 3 predictions
  uncertain: boolean; // true if top class is 'unknown' or topConfidenceBp < minConfidenceBp
  reason?: "low_confidence" | "unknown_class";
}

export interface ScannerConfig {
  enabled: boolean;
  minConfidenceBp: number; // default 7000 (70.00%)
  modelVersion: string; // e.g. "crop-v1"
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface ScannerCondition {
  classId: string;
  crop: string;
  nameEn: string;
  nameMr: string;
  adviceEn: string;
  adviceMr: string;
  productIds: string[];
  isHealthy: boolean;
  active: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface CropScanLogEntry {
  id: string;
  uid: string;
  classId: string;
  confidenceBp: number;
  modelVersion: string;
  createdAt: string;
}

/** Product representation exposed safely to the scanner (never base price or cost). */
export interface ScannerProductSummary {
  id: string;
  name: string;
  category: string;
  imageUrl?: string;
  sellingPriceFromPaise: number;
  sizes: Array<{
    amount: number;
    unit: string;
    sellingPricePaise: number;
  }>;
}

export interface ScannerConditionResponse extends ScannerCondition {
  products: ScannerProductSummary[];
}
