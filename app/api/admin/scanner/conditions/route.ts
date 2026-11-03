import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller, callerErrorResponse } from "@/lib/server-guards";
import type { ScannerCondition } from "@/lib/scanner/types";

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const snap = await db.collection("scannerConditions").get();
    const conditions: ScannerCondition[] = [];

    snap.forEach((doc) => {
      const d = doc.data();
      conditions.push({
        classId: doc.id,
        crop: d.crop || "",
        nameEn: d.nameEn || "",
        nameMr: d.nameMr || "",
        adviceEn: d.adviceEn || "",
        adviceMr: d.adviceMr || "",
        productIds: Array.isArray(d.productIds) ? d.productIds : [],
        isHealthy: Boolean(d.isHealthy),
        active: Boolean(d.active),
        updatedAt: d.updatedAt?.toDate?.()?.toISOString?.() ?? (typeof d.updatedAt === "string" ? d.updatedAt : null),
        updatedBy: d.updatedBy ?? null,
      });
    });

    // Sort by crop, then nameEn
    conditions.sort((a, b) => a.crop.localeCompare(b.crop) || a.nameEn.localeCompare(b.nameEn));

    return NextResponse.json({ conditions });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("GET /api/admin/scanner/conditions error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
