import { describe, it, expect } from "vitest";
import {
  calculateCenterCrop,
  normalizePixelMobileNetV2,
  cropRgba,
  bilinearResizeRgba,
  cropAndPreprocessRgba,
  MODEL_INPUT_SIZE,
} from "@/lib/scanner/preprocess";
import parityFixture from "./fixtures/scanner/parity_fixture.json";

describe("Scanner Preprocessing (lib/scanner/preprocess.ts)", () => {
  describe("calculateCenterCrop", () => {
    it("handles square dimensions (1:1 aspect ratio)", () => {
      const crop = calculateCenterCrop(224, 224);
      expect(crop).toEqual({ sx: 0, sy: 0, sWidth: 224, sHeight: 224 });
    });

    it("center-crops landscape image (320x240)", () => {
      const crop = calculateCenterCrop(320, 240);
      expect(crop).toEqual(parityFixture.expected_center_crop);
    });

    it("center-crops portrait image (240x320)", () => {
      const crop = calculateCenterCrop(240, 320);
      expect(crop).toEqual({ sx: 0, sy: 40, sWidth: 240, sHeight: 240 });
    });

    it("throws error for non-positive dimensions", () => {
      expect(() => calculateCenterCrop(0, 100)).toThrow(/Invalid dimensions/);
      expect(() => calculateCenterCrop(-50, -50)).toThrow(/Invalid dimensions/);
    });
  });

  describe("normalizePixelMobileNetV2 (Python Parity Test)", () => {
    it("matches Python MobileNetV2 preprocess_input [-1, 1] within stated tolerance", () => {
      for (const sample of parityFixture.pixel_normalization_samples) {
        const jsNormalized = normalizePixelMobileNetV2(sample.raw_uint8);
        expect(Math.abs(jsNormalized - sample.expected_float32)).toBeLessThan(sample.tolerance);
      }
    });

    it("does NOT scale to [0, 1] (confirms it is NOT raw / 255)", () => {
      // 0 in /255 is 0.0, but in MobileNetV2 is -1.0
      expect(normalizePixelMobileNetV2(0)).toBe(-1.0);
      // 127.5 in /255 is 0.5, but in MobileNetV2 is 0.0
      expect(normalizePixelMobileNetV2(127.5)).toBe(0.0);
      // 255 in /255 is 1.0, and in MobileNetV2 is 1.0
      expect(normalizePixelMobileNetV2(255)).toBe(1.0);
    });
  });

  describe("cropRgba & bilinearResizeRgba", () => {
    it("extracts exact sub-rectangle from RGBA buffer", () => {
      // 4x4 image with distinct row values
      const w = 4;
      const h = 4;
      const src = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          src[idx] = y * 10;     // R
          src[idx + 1] = x * 10; // G
          src[idx + 2] = 100;    // B
          src[idx + 3] = 255;    // A
        }
      }

      // Crop 2x2 from center: sx=1, sy=1, sWidth=2, sHeight=2
      const cropped = cropRgba(src, w, { sx: 1, sy: 1, sWidth: 2, sHeight: 2 });
      expect(cropped.length).toBe(2 * 2 * 4);

      // (1, 1): R=10, G=10
      expect(cropped[0]).toBe(10);
      expect(cropped[1]).toBe(10);
      // (2, 1): R=10, G=20
      expect(cropped[4]).toBe(10);
      expect(cropped[5]).toBe(20);
      // (1, 2): R=20, G=10
      expect(cropped[8]).toBe(20);
      expect(cropped[9]).toBe(10);
      // (2, 2): R=20, G=20
      expect(cropped[12]).toBe(20);
      expect(cropped[13]).toBe(20);
    });

    it("resizes buffer using bilinear interpolation", () => {
      // 2x2 image
      const src = new Uint8ClampedArray([
        0, 0, 0, 255,     100, 0, 0, 255,
        0, 100, 0, 255,   100, 100, 0, 255,
      ]);
      const resized = bilinearResizeRgba(src, 2, 2, 3, 3);
      expect(resized.length).toBe(3 * 3 * 4);
      // Corners should match exactly
      expect(resized[0]).toBe(0); // top-left
      expect(resized[8]).toBe(100); // top-right
      // Center pixel (1, 1) should interpolate to ~50
      expect(resized[16]).toBe(50);
      expect(resized[17]).toBe(50);
    });
  });

  describe("cropAndPreprocessRgba end-to-end", () => {
    it("produces Float32Array RGB tensor shaped [224, 224, 3] bounded in [-1.0, 1.0]", () => {
      const width = 100;
      const height = 150;
      const buffer = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < buffer.length; i += 4) {
        buffer[i] = (i * 7) % 256;     // R
        buffer[i + 1] = (i * 13) % 256; // G
        buffer[i + 2] = (i * 19) % 256; // B
        buffer[i + 3] = 255;           // A
      }

      const preprocessed = cropAndPreprocessRgba(buffer, width, height, MODEL_INPUT_SIZE);

      expect(preprocessed).toBeInstanceOf(Float32Array);
      expect(preprocessed.length).toBe(MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 3);

      for (let i = 0; i < preprocessed.length; i++) {
        expect(preprocessed[i]).toBeGreaterThanOrEqual(-1.0);
        expect(preprocessed[i]).toBeLessThanOrEqual(1.0);
      }
    });
  });
});
