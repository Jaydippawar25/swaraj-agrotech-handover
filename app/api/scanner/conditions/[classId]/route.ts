import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller, callerErrorResponse } from "@/lib/server-guards";
import type { ScannerConditionResponse, ScannerProductSummary } from "@/lib/scanner/types";

export async function GET(
  request: Request,
  props: { params: Promise<{ classId: string }> }
) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("client")) {
      return NextResponse.json({ error: "Forbidden. Client role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const { classId } = await props.params;
    if (!classId || typeof classId !== "string") {
      return NextResponse.json({ error: "Invalid classId" }, { status: 400 });
    }

    const conditionDoc = await db.collection("scannerConditions").doc(classId).get();
    if (!conditionDoc.exists) {
      return NextResponse.json({ error: "Condition not found" }, { status: 404 });
    }

    const cond = conditionDoc.data()!;
    if (!cond.active) {
      return NextResponse.json({ error: "Condition is inactive" }, { status: 404 });
    }

    // Resolve mapped active products only, ensuring NO base price/cost leak (SI-35 & SI-36)
    const productIds: string[] = Array.isArray(cond.productIds) ? cond.productIds : [];
    const products: ScannerProductSummary[] = [];

    if (productIds.length > 0) {
      // Fetch in chunks / parallel
      const productSnaps = await Promise.all(
        productIds.map((pid) => db.collection("products").doc(pid).get())
      );

      for (const snap of productSnaps) {
        if (!snap.exists) continue;
        const p = snap.data()!;
        if (!p.active) continue;

        const sizes = Array.isArray(p.sizes)
          ? p.sizes.map((s: { amount: number; unit: string; sellingPricePaise: number }) => ({
              amount: s.amount,
              unit: s.unit,
              sellingPricePaise: s.sellingPricePaise,
            }))
          : [];

        // Safe client fields only
        products.push({
          id: snap.id,
          name: p.name || "",
          category: p.category || "",
          imageUrl: p.imageUrl || undefined,
          sellingPriceFromPaise: typeof p.priceFromPaise === "number" ? p.priceFromPaise : (sizes[0]?.sellingPricePaise ?? 0),
          sizes,
        });
      }
    }

    const responsePayload: ScannerConditionResponse = {
      classId,
      crop: cond.crop || "",
      nameEn: cond.nameEn || "",
      nameMr: cond.nameMr || "",
      adviceEn: cond.adviceEn || "",
      adviceMr: cond.adviceMr || "",
      productIds,
      isHealthy: Boolean(cond.isHealthy),
      active: Boolean(cond.active),
      updatedAt: cond.updatedAt?.toDate?.()?.toISOString?.() ?? (typeof cond.updatedAt === "string" ? cond.updatedAt : null),
      updatedBy: cond.updatedBy ?? null,
      products,
    };

    return NextResponse.json(responsePayload);
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("GET /api/scanner/conditions/[classId] error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
