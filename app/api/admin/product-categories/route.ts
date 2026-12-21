import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import {
  DEFAULT_PRODUCT_CATEGORIES,
  mergeCategory,
  removeCategory,
  sanitizeStoredCategories,
  validateCategoryName,
} from "@/lib/catalogue/product-categories";

const SETTINGS_DOC = "productCategories";

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const snap = await db.collection("settings").doc(SETTINGS_DOC).get();
    const categories = snap.exists
      ? sanitizeStoredCategories(snap.data()?.categories)
      : [...DEFAULT_PRODUCT_CATEGORIES];

    return NextResponse.json({ categories });
  } catch (error: unknown) {
    console.error("GET /api/admin/product-categories error:", error);
    return NextResponse.json({ error: "Couldn't load categories." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const nameInput =
      typeof body === "object" && body !== null && "name" in body
        ? (body as { name: unknown }).name
        : undefined;
    const validated = validateCategoryName(nameInput);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const ref = db.collection("settings").doc(SETTINGS_DOC);
    const result = await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["admin", "superadmin"] });
      const snap = await t.get(ref);
      const current = snap.exists
        ? sanitizeStoredCategories(snap.data()?.categories)
        : [...DEFAULT_PRODUCT_CATEGORIES];
      const { next, added } = mergeCategory(current, validated.value);
      if (!snap.exists || added) {
        t.set(ref, {
          categories: next,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }
      return { categories: next, added };
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("POST /api/admin/product-categories error:", error);
    return NextResponse.json({ error: "Couldn't save category." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const nameInput =
      typeof body === "object" && body !== null && "name" in body
        ? (body as { name: unknown }).name
        : undefined;
    const validated = validateCategoryName(nameInput);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const ref = db.collection("settings").doc(SETTINGS_DOC);
    const result = await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["admin", "superadmin"] });
      const snap = await t.get(ref);
      const current = snap.exists
        ? sanitizeStoredCategories(snap.data()?.categories)
        : [...DEFAULT_PRODUCT_CATEGORIES];
      const { next, removed } = removeCategory(current, validated.value);
      if (!snap.exists || removed) {
        t.set(ref, {
          categories: next,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }
      return { categories: next, removed };
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("DELETE /api/admin/product-categories error:", error);
    return NextResponse.json({ error: "Couldn't remove category." }, { status: 500 });
  }
}
