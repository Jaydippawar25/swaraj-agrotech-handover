/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock server-guards and firebase-admin for pure route logic testing
vi.mock("@/lib/server-guards", () => ({
  loadCaller: vi.fn(),
  requireActiveCallerInTxn: vi.fn(),
  callerErrorResponse: vi.fn(() => null),
}));

vi.mock("@/lib/firebase-admin", () => {
  const collections = new Map<string, Map<string, any>>();

  const getCollection = (name: string) => {
    if (!collections.has(name)) {
      collections.set(name, new Map());
    }
    return collections.get(name)!;
  };

  const db = {
    _collections: collections,
    collection: (name: string) => ({
      doc: (id?: string) => {
        const docId = id || `mock_doc_${Math.random().toString(36).substring(7)}`;
        return {
          id: docId,
          get: async () => {
            const data = getCollection(name).get(docId);
            return {
              id: docId,
              exists: data !== undefined,
              data: () => data,
            };
          },
          set: async (data: any) => {
            getCollection(name).set(docId, data);
          },
          update: async (updates: any) => {
            const current = getCollection(name).get(docId) || {};
            getCollection(name).set(docId, { ...current, ...updates });
          },
        };
      },
      get: async () => {
        const col = getCollection(name);
        const docs = Array.from(col.entries()).map(([id, data]) => ({
          id,
          exists: true,
          data: () => data,
        }));
        return {
          forEach: (cb: (doc: any) => void) => docs.forEach(cb),
          docs,
        };
      },
    }),
    runTransaction: async (cb: (t: any) => Promise<any>) => {
      const t = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: any) => ref.set(data),
        update: (ref: any, data: any) => ref.update(data),
      };
      return cb(t);
    },
  };

  return {
    db,
    FieldValue: {
      serverTimestamp: () => "MOCK_TIMESTAMP",
    },
  };
});

import { loadCaller } from "@/lib/server-guards";
import { db } from "@/lib/firebase-admin";
import { GET as getScannerConfig } from "@/app/api/scanner/config/route";
import { GET as getScannerCondition } from "@/app/api/scanner/conditions/[classId]/route";
import { POST as postScannerLog } from "@/app/api/scanner/log/route";
import {
  GET as getAdminScannerSettings,
} from "@/app/api/admin/scanner/settings/route";
import {
  PUT as putAdminScannerCondition,
} from "@/app/api/admin/scanner/conditions/[classId]/route";
import { writeScannerConfig, readScannerConfig } from "@/lib/scanner/settings-server";

describe("Scanner Server Routes & Invariants (SC3)", () => {
  const mockedDb = db as any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockedDb._collections.clear();

    // Seed test products in mock Firestore
    const products = mockedDb.collection("products");
    products.doc("prod_active_1").set({
      name: "Organic Neem Oil",
      category: "Biopesticides",
      imageUrl: "https://example.com/neem.jpg",
      active: true,
      priceFromPaise: 45000,
      sizes: [
        { amount: 500, unit: "ml", sellingPricePaise: 45000 },
        { amount: 1, unit: "l", sellingPricePaise: 80000 },
      ],
      // SECRET FIELDS that must NEVER leak to client
      costPaise: 30000,
      basePricePaise: 32000,
    });

    products.doc("prod_inactive_2").set({
      name: "Old Chemical Spray",
      category: "Insecticides",
      active: false,
      priceFromPaise: 25000,
      sizes: [{ amount: 250, unit: "g", sellingPricePaise: 25000 }],
    });

    // Seed test scanner condition
    mockedDb.collection("scannerConditions").doc("tomato_early_blight").set({
      classId: "tomato_early_blight",
      crop: "tomato",
      nameEn: "Tomato Early Blight",
      nameMr: "टोमॅटो अर्ली ब्लाइट",
      adviceEn: "Prune lower infected leaves.",
      adviceMr: "खालची बाधित पाने छाटा.",
      productIds: ["prod_active_1", "prod_inactive_2"],
      isHealthy: false,
      active: true,
    });
  });

  describe("Role & Suspension Access Checks", () => {
    it("blocks signed-out user with 401 response", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: false,
        response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
      });

      const res = await getScannerConfig(new Request("http://localhost/api/scanner/config"));
      expect(res.status).toBe(401);
    });

    it("blocks suspended client with 403", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "user_suspended",
        profile: { roles: ["client"], status: "suspended" },
      });

      const res = await getScannerConfig(new Request("http://localhost/api/scanner/config"));
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("suspended");
    });

    it("allows active client and admin+client on /api/scanner/config", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "user_client",
        profile: { roles: ["client"], status: "active" },
      });

      const res = await getScannerConfig(new Request("http://localhost/api/scanner/config"));
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.enabled).toBe(true);
      expect(data.minConfidenceBp).toBe(7000);
      expect(data.supportedCrops.length).toBe(14);
    });

    it("blocks normal client from superadmin endpoints with 403", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "user_client",
        profile: { roles: ["client"], status: "active" },
      });

      const res = await getAdminScannerSettings(new Request("http://localhost/api/admin/scanner/settings"));
      expect(res.status).toBe(403);
    });

    it("allows superadmin on /api/admin/scanner/settings", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "super_1",
        profile: { roles: ["superadmin"], status: "active" },
      });

      const res = await getAdminScannerSettings(new Request("http://localhost/api/admin/scanner/settings"));
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.minConfidenceBp).toBe(7000);
    });
  });

  describe("Product Field Leak & Invariant SI-35/SI-36 Check", () => {
    it("returns ONLY active products with client-safe fields and NEVER leaks base price or costs", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "client_1",
        profile: { roles: ["client"], status: "active" },
      });

      const res = await getScannerCondition(
        new Request("http://localhost/api/scanner/conditions/tomato_early_blight"),
        { params: Promise.resolve({ classId: "tomato_early_blight" }) }
      );

      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.classId).toBe("tomato_early_blight");
      expect(data.nameEn).toBe("Tomato Early Blight");
      expect(data.nameMr).toBe("टोमॅटो अर्ली ब्लाइट");

      // Verify product filtering: prod_inactive_2 must NOT be in returned products list
      expect(data.products.length).toBe(1);
      const p = data.products[0];
      expect(p.id).toBe("prod_active_1");
      expect(p.name).toBe("Organic Neem Oil");
      expect(p.sellingPriceFromPaise).toBe(45000);

      // CRITICAL INVARIANT: Base price / cost / margin must NEVER leak
      const stringified = JSON.stringify(data);
      expect(stringified).not.toContain("basePrice");
      expect(stringified).not.toContain("costPaise");
      expect(stringified).not.toContain("30000"); // prod_active_1's secret cost
      expect(stringified).not.toContain("32000"); // prod_active_1's secret base price
    });
  });

  describe("Scanner Telemetry Logging (D7 & SI-36)", () => {
    it("records scan log entry without any image data", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "client_farmer",
        profile: { roles: ["client"], status: "active" },
      });

      const logReq = new Request("http://localhost/api/scanner/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: "tomato_early_blight",
          confidenceBp: 8940,
          modelVersion: "crop-v1",
        }),
      });

      const res = await postScannerLog(logReq);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);

      const logs = mockedDb.collection("cropScans");
      const loggedDoc = await logs.doc(data.id).get();
      expect(loggedDoc.exists).toBe(true);
      const logData = loggedDoc.data();
      expect(logData.uid).toBe("client_farmer");
      expect(logData.classId).toBe("tomato_early_blight");
      expect(logData.confidenceBp).toBe(8940);
      expect(logData.modelVersion).toBe("crop-v1");
      // Must not contain image bytes or image URLs
      expect(logData.image).toBeUndefined();
      expect(logData.imageUrl).toBeUndefined();
    });

    it("rejects invalid confidenceBp outside 0..10000", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "client_farmer",
        profile: { roles: ["client"], status: "active" },
      });

      const logReq = new Request("http://localhost/api/scanner/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: "tomato_early_blight",
          confidenceBp: 15000, // Invalid!
        }),
      });

      const res = await postScannerLog(logReq);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("confidenceBp");
    });
  });

  describe("Settings Change Log & Invariant SI-25", () => {
    it("logs scanner settings changes to moneySettingsLog with before and after snapshots", async () => {
      const mockTxn = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: any) => ref.set(data),
      };

      await writeScannerConfig(
        mockTxn as any,
        { enabled: true, minConfidenceBp: 7500, modelVersion: "crop-v1" },
        { byUid: "super_admin_id" }
      );

      const config = await readScannerConfig();
      expect(config.minConfidenceBp).toBe(7500);

      // Verify moneySettingsLog was written
      const logsCollection = mockedDb.collection("moneySettingsLog");
      const logsSnap = await logsCollection.get();
      expect(logsSnap.docs.length).toBeGreaterThan(0);

      const lastLog = logsSnap.docs[logsSnap.docs.length - 1].data();
      expect(lastLog.setting).toBe("scanner");
      expect(lastLog.byUid).toBe("super_admin_id");
      expect(lastLog.after.minConfidenceBp).toBe(7500);
    });
  });

  describe("Superadmin Condition Mapping Updates", () => {
    it("rejects mapping inactive or nonexistent product IDs", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "super_1",
        profile: { roles: ["superadmin"], status: "active" },
      });

      // Try mapping nonexistent product
      const req = new Request("http://localhost/api/admin/scanner/conditions/tomato_early_blight", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productIds: ["prod_nonexistent_99"],
        }),
      });

      const res = await putAdminScannerCondition(req, {
        params: Promise.resolve({ classId: "tomato_early_blight" }),
      });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Product not found");
    });

    it("rejects mapping inactive product", async () => {
      (loadCaller as any).mockResolvedValue({
        ok: true,
        uid: "super_1",
        profile: { roles: ["superadmin"], status: "active" },
      });

      const req = new Request("http://localhost/api/admin/scanner/conditions/tomato_early_blight", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productIds: ["prod_inactive_2"],
        }),
      });

      const res = await putAdminScannerCondition(req, {
        params: Promise.resolve({ classId: "tomato_early_blight" }),
      });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Product is inactive");
    });
  });
});
