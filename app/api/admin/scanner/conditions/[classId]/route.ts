import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  loadCaller,
  callerErrorResponse,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";

export async function PUT(
  request: Request,
  props: { params: Promise<{ classId: string }> }
) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const { classId } = await props.params;
    if (!classId || typeof classId !== "string") {
      return NextResponse.json({ error: "Invalid classId" }, { status: 400 });
    }

    const body = await request.json();
    const { nameEn, nameMr, adviceEn, adviceMr, productIds, active } = body ?? {};

    // Validate productIds if provided
    let safeProductIds: string[] | undefined;
    if (productIds !== undefined) {
      if (!Array.isArray(productIds)) {
        return NextResponse.json({ error: "productIds must be an array" }, { status: 400 });
      }
      if (productIds.length > 20) {
        return NextResponse.json({ error: "At most 20 products may be mapped per condition" }, { status: 400 });
      }

      // Check each product exists and is active
      for (const pid of productIds) {
        if (typeof pid !== "string" || pid.trim().length === 0) {
          return NextResponse.json({ error: "Invalid productId format" }, { status: 400 });
        }
        const pSnap = await db.collection("products").doc(pid).get();
        if (!pSnap.exists) {
          return NextResponse.json({ error: `Product not found: ${pid}` }, { status: 400 });
        }
        if (!pSnap.data()?.active) {
          return NextResponse.json({ error: `Product is inactive: ${pid}` }, { status: 400 });
        }
      }
      safeProductIds = productIds;
    }

    const conditionRef = db.collection("scannerConditions").doc(classId);

    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      const snap = await t.get(conditionRef);
      if (!snap.exists) {
        throw new Error("Condition not found");
      }

      const updates: Record<string, unknown> = {
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      };

      if (typeof nameEn === "string" && nameEn.trim().length > 0) updates.nameEn = nameEn.trim().slice(0, 100);
      if (typeof nameMr === "string" && nameMr.trim().length > 0) updates.nameMr = nameMr.trim().slice(0, 100);
      if (typeof adviceEn === "string" && adviceEn.trim().length > 0) updates.adviceEn = adviceEn.trim().slice(0, 1000);
      if (typeof adviceMr === "string" && adviceMr.trim().length > 0) updates.adviceMr = adviceMr.trim().slice(0, 1000);
      if (typeof active === "boolean") updates.active = active;
      if (safeProductIds !== undefined) updates.productIds = safeProductIds;

      t.update(conditionRef, updates);
    });

    return NextResponse.json({ success: true, message: `Condition ${classId} updated` });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error(`PUT /api/admin/scanner/conditions/[classId] error:`, error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
