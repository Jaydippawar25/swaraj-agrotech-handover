import { describe, it, expect } from "vitest";
import {
  extractCrop,
  formatClassTitle,
  defaultConditionPayload,
} from "../scripts/migrate/scanner-seed.mjs";

describe("Scanner Seed Script Unit Logic (scripts/migrate/scanner-seed.mjs)", () => {
  describe("extractCrop", () => {
    it("extracts simple crop prefixes", () => {
      expect(extractCrop("apple_scab")).toBe("apple");
      expect(extractCrop("tomato_early_blight")).toBe("tomato");
      expect(extractCrop("corn_common_rust")).toBe("corn");
      expect(extractCrop("grape_esca")).toBe("grape");
    });

    it("extracts compound crop prefixes", () => {
      expect(extractCrop("bell_pepper_bacterial_spot")).toBe("bell_pepper");
      expect(extractCrop("bell_pepper_healthy")).toBe("bell_pepper");
    });

    it("handles unknown class", () => {
      expect(extractCrop("unknown")).toBe("unknown");
    });
  });

  describe("formatClassTitle", () => {
    it("capitalizes words correctly", () => {
      expect(formatClassTitle("tomato_early_blight")).toBe("Tomato Early Blight");
      expect(formatClassTitle("apple_cedar_rust")).toBe("Apple Cedar Rust");
      expect(formatClassTitle("potato_healthy")).toBe("Potato Healthy");
    });
  });

  describe("defaultConditionPayload", () => {
    it("creates bilingual payload with empty productIds", () => {
      const payload = defaultConditionPayload("tomato_early_blight");

      expect(payload.classId).toBe("tomato_early_blight");
      expect(payload.crop).toBe("tomato");
      expect(payload.nameEn).toBe("Tomato Early Blight");
      expect(payload.nameMr).toContain("टोमॅटो");
      expect(payload.adviceEn.length).toBeGreaterThan(10);
      expect(payload.adviceMr.length).toBeGreaterThan(10);
      expect(payload.productIds).toEqual([]);
      expect(payload.isHealthy).toBe(false);
      expect(payload.active).toBe(true);
    });

    it("marks healthy conditions properly", () => {
      const payload = defaultConditionPayload("potato_healthy");

      expect(payload.isHealthy).toBe(true);
      expect(payload.nameMr).toContain("निरोगी बटाटा");
      expect(payload.productIds).toEqual([]);
      expect(payload.active).toBe(true);
    });

    it("configures unknown negative class with active: false default", () => {
      const payload = defaultConditionPayload("unknown");

      expect(payload.classId).toBe("unknown");
      expect(payload.crop).toBe("unknown");
      expect(payload.isHealthy).toBe(false);
      expect(payload.active).toBe(false);
      expect(payload.productIds).toEqual([]);
    });
  });
});
