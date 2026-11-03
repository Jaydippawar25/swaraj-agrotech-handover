import { describe, it, expect, beforeEach } from "vitest";
import {
  checkImageFile,
  classifyPreprocessedArray,
  resetScannerCache,
} from "@/lib/scanner/infer";
import fs from "fs";
import path from "path";

describe("Scanner Inference & Safety Logic (lib/scanner/infer.ts)", () => {
  beforeEach(() => {
    resetScannerCache();
  });

  describe("checkImageFile", () => {
    it("accepts valid JPEG, PNG and WebP files", () => {
      expect(checkImageFile({ name: "leaf.jpg", type: "image/jpeg", size: 500_000 })).toEqual({ ok: true });
      expect(checkImageFile({ name: "leaf.png", type: "image/png", size: 1_200_000 })).toEqual({ ok: true });
      expect(checkImageFile({ name: "leaf.webp", type: "image/webp", size: 400_000 })).toEqual({ ok: true });
    });

    it("rejects HEIC / HEIF with specific 'heic' reason", () => {
      expect(checkImageFile({ name: "leaf.heic", type: "image/heic", size: 500_000 })).toEqual({
        ok: false,
        reason: "heic",
      });
      expect(checkImageFile({ name: "photo.HEIF", type: "", size: 500_000 })).toEqual({
        ok: false,
        reason: "heic",
      });
    });

    it("rejects oversized images (> 20MB)", () => {
      expect(checkImageFile({ name: "leaf.jpg", type: "image/jpeg", size: 21 * 1024 * 1024 })).toEqual({
        ok: false,
        reason: "too_large",
      });
    });

    it("rejects non-image files with 'wrong_type'", () => {
      expect(checkImageFile({ name: "notes.pdf", type: "application/pdf", size: 100_000 })).toEqual({
        ok: false,
        reason: "wrong_type",
      });
      expect(checkImageFile({ name: "script.js", type: "text/javascript", size: 10_000 })).toEqual({
        ok: false,
        reason: "wrong_type",
      });
    });
  });

  describe("labels dictionary integrity", () => {
    it("verifies public/models/crop-v1/labels.json contains all 39 classes", () => {
      const labelsPath = path.join(process.cwd(), "public/models/crop-v1/labels.json");
      expect(fs.existsSync(labelsPath)).toBe(true);

      const content = JSON.parse(fs.readFileSync(labelsPath, "utf-8"));
      expect(Array.isArray(content.classes)).toBe(true);
      expect(content.classes.length).toBe(39);

      // Verify key crops
      expect(content.classes).toContain("tomato_early_blight");
      expect(content.classes).toContain("potato_late_blight");
      expect(content.classes).toContain("apple_scab");
      expect(content.classes).toContain("corn_common_rust");
      expect(content.classes).toContain("grape_black_rot");
      // The 39th class must be unknown
      expect(content.classes[38]).toBe("unknown");
    });
  });

  describe("classifyPreprocessedArray threshold & unknown logic", () => {
    const mockLabels = [
      "apple_scab",
      "potato_early_blight",
      "tomato_early_blight",
      "unknown",
    ];

    it("returns confident result when top class exceeds minConfidenceBp (e.g. 8940 bp >= 7000 bp)", async () => {
      const dummyInput = new Float32Array(224 * 224 * 3);
      const mockModel = {
        predict: () => ({
          squeeze: () => ({
            dataSync: () => new Float32Array([0.05, 0.056, 0.894, 0.0]),
          }),
        }),
      };

      const result = await classifyPreprocessedArray(dummyInput, mockLabels, mockModel, 7000);

      expect(result.topClassId).toBe("tomato_early_blight");
      expect(result.topConfidenceBp).toBe(8940);
      expect(result.uncertain).toBe(false);
      expect(result.reason).toBeUndefined();
      expect(result.predictions.length).toBe(3);
      expect(result.predictions[0].classId).toBe("tomato_early_blight");
      expect(result.predictions[1].classId).toBe("potato_early_blight");
      expect(result.predictions[2].classId).toBe("apple_scab");
    });

    it("returns uncertain: true with 'low_confidence' when confidence is below threshold (e.g. 6420 bp < 7000 bp)", async () => {
      const dummyInput = new Float32Array(224 * 224 * 3);
      const mockModel = {
        predict: () => ({
          squeeze: () => ({
            dataSync: () => new Float32Array([0.20, 0.158, 0.642, 0.0]),
          }),
        }),
      };

      const result = await classifyPreprocessedArray(dummyInput, mockLabels, mockModel, 7000);

      expect(result.topClassId).toBe("tomato_early_blight");
      expect(result.topConfidenceBp).toBe(6420);
      expect(result.uncertain).toBe(true);
      expect(result.reason).toBe("low_confidence");
    });

    it("returns uncertain: true with 'unknown_class' when top class is 'unknown' even with high confidence", async () => {
      const dummyInput = new Float32Array(224 * 224 * 3);
      const mockModel = {
        predict: () => ({
          squeeze: () => ({
            dataSync: () => new Float32Array([0.02, 0.01, 0.01, 0.96]),
          }),
        }),
      };

      const result = await classifyPreprocessedArray(dummyInput, mockLabels, mockModel, 7000);

      expect(result.topClassId).toBe("unknown");
      expect(result.topConfidenceBp).toBe(9600);
      expect(result.uncertain).toBe(true);
      expect(result.reason).toBe("unknown_class");
    });
  });
});
