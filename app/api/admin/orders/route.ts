import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { CursorError, cursorSnapshot, invalidCursorResponse, limitOrResponse, pageOf } from "@/lib/lists/cursor-server";

/**
 * GET /api/admin/orders — the admin order list.
 *
 * M6.1 B6 (I-42, plan §5.1 R6): paged. `status` and `deliveryStatus` stay
 * server-side filters, the order stays `createdAt` newest first (the existing
 * `orders (status, createdAt DESC)`, `(deliveryStatus, createdAt DESC)` and
 * `(status, deliveryStatus, createdAt DESC)` indexes cover every combination),
 * and the response keeps its `orders` key and adds `nextCursor` (D2).
 * `limit` (default 25, max 100) and `cursor` (the last order id of the
 * previous page; unknown → 400 INVALID_CURSOR). `orderId` still looks up one
 * order, with `nextCursor: null`.
 */
export async function GET(request: Request) {
  try {
    // A3: a suspended admin loses privileged reads too, not just writes.
    const caller = await loadCaller(request);
    if (!caller.ok) {
      if (caller.response.status === 500) {
        return NextResponse.json({ orders: [], nextCursor: null });
      }
      return caller.response;
    }

    const roles = caller.profile.roles;
    if (!roles.includes("admin") && !roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Admin or Superadmin role required." }, { status: 403 });
    }

    const url = new URL(request.url);
    const orderIdParam = url.searchParams.get("orderId");
    const statusParam = url.searchParams.get("status");
    const deliveryStatusParam = url.searchParams.get("deliveryStatus");
    const limited = limitOrResponse(url);
    if ("response" in limited) return limited.response;

    const orders: Record<string, unknown>[] = [];
    const toRow = (id: string, data: FirebaseFirestore.DocumentData) => ({
      id,
      ...data,
      createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null,
      updatedAt: data.updatedAt ? data.updatedAt.toDate().toISOString() : null,
    });

    if (orderIdParam) {
      const docSnap = await db.collection("orders").doc(orderIdParam).get();
      if (docSnap.exists) {
        const data = docSnap.data()!;
        let match = true;
        if (statusParam && data.status !== statusParam) match = false;
        if (deliveryStatusParam && data.deliveryStatus !== deliveryStatusParam) match = false;
        if (match) orders.push(toRow(docSnap.id, data));
      }
      return NextResponse.json({ orders, nextCursor: null });
    }

    let after: Awaited<ReturnType<typeof cursorSnapshot>>;
    try {
      after = await cursorSnapshot("orders", url.searchParams.get("cursor"));
    } catch (error: unknown) {
      if (error instanceof CursorError) return invalidCursorResponse();
      throw error;
    }

    const ordersCol = db.collection("orders");
    let query: FirebaseFirestore.Query = ordersCol;
    if (statusParam) query = query.where("status", "==", statusParam);
    if (deliveryStatusParam) query = query.where("deliveryStatus", "==", deliveryStatusParam);
    query = query.orderBy("createdAt", "desc");
    if (after) query = query.startAfter(after);

    const summaryPromise =
      typeof (ordersCol as { count?: unknown }).count === "function"
        ? (async () => {
            try {
              const [totalSnap, paidSnap, pendingSnap, deliveredSnap, revenueSnap] = await Promise.all([
                ordersCol.count().get(),
                ordersCol.where("status", "==", "paid").count().get(),
                ordersCol.where("status", "==", "pending").count().get(),
                ordersCol.where("deliveryStatus", "==", "delivered").count().get(),
                ordersCol.where("status", "==", "paid").select("amountPaise").get(),
              ]);
              let revenuePaise = 0;
              revenueSnap.docs.forEach((d) => {
                const amt = d.data()?.amountPaise;
                if (typeof amt === "number" && Number.isFinite(amt)) revenuePaise += amt;
              });
              return {
                total: totalSnap.data().count,
                paid: paidSnap.data().count,
                pending: pendingSnap.data().count,
                delivered: deliveredSnap.data().count,
                revenuePaise,
              };
            } catch {
              return undefined;
            }
          })()
        : Promise.resolve(undefined);

    const [ordersSnap, summary] = await Promise.all([
      query.limit(limited.limit + 1).get(),
      summaryPromise,
    ]);
    const { page, nextCursor } = pageOf(ordersSnap.docs, limited.limit);
    for (const doc of page) orders.push(toRow(doc.id, doc.data()));

    return NextResponse.json({ orders, nextCursor, ...(summary ? { summary } : {}) });
  } catch (error: unknown) {
    console.error("Fetch admin orders error:", error);
    return NextResponse.json({ orders: [], nextCursor: null });
  }
}
