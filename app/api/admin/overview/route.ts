import { NextResponse } from "next/server";
import { AggregateField } from "firebase-admin/firestore";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { storedSteps } from "@/lib/ranks/config";
import { poolNotRunYear } from "@/lib/admin-pool/years-server";

/**
 * Admin / Superadmin overview counts (M5.1b, plan §7.1 — closes I-05 and I-06).
 *
 * Replaces the old dashboard, which read collections with the **client** SDK and
 * therefore hit rules that deny an unconstrained `orders` list, leaving the whole
 * page showing an error. It also read a collection that does not exist
 * (`payoutRequests`) and filtered on a status value that is not in the Payout
 * union, so that tile silently reported 0.
 *
 * Two rules follow from that history:
 *   1. Everything here runs through the Admin SDK with server-side aggregations
 *      (`count()` / `sum()`), so no document payloads are downloaded.
 *   2. **Any aggregation or index failure returns 500 with a clear message.**
 *      This endpoint must never answer with zeros, because a zero that means
 *      "query failed" is exactly the bug this replaces (I-30).
 */

/** Shape returned on success. */
interface OverviewResponse {
  ordersAwaitingDispatch: number;
  ordersInTransit: number;
  payoutsRequested: { count: number; amountPaise: number };
  payoutsApproved: { count: number; amountPaise: number };
  activeClients: number;
  suspendedUsers: number;
  pendingInvites: number;
  products: { total: number; active: number };
  config?: { commissionValid: boolean; rankSteps: number; poolNotRunYear: string | null };
}

export async function GET(request: Request) {
  try {
    // A3: a suspended admin loses privileged reads too.
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    const roles = caller.profile.roles;
    const isSuperadmin = roles.includes("superadmin");
    const isAdmin = roles.includes("admin") || isSuperadmin;

    if (!isAdmin) {
      return NextResponse.json({ error: "Forbidden. Admin or Superadmin role required." }, { status: 403 });
    }

    const countOf = async (query: FirebaseFirestore.Query): Promise<number> => {
      const snap = await query.count().get();
      return snap.data().count;
    };

    const countAndSumOf = async (
      query: FirebaseFirestore.Query,
      field: string
    ): Promise<{ count: number; amountPaise: number }> => {
      const snap = await query
        .aggregate({ count: AggregateField.count(), total: AggregateField.sum(field) })
        .get();
      const data = snap.data();
      return { count: data.count, amountPaise: data.total ?? 0 };
    };

    const orders = db.collection("orders");
    const payouts = db.collection("payouts");
    const users = db.collection("users");
    const products = db.collection("products");
    const invites = db.collection("invites");

    const [
      ordersAwaitingDispatch,
      ordersInTransit,
      payoutsRequested,
      payoutsApproved,
      activeClients,
      suspendedUsers,
      pendingInvitesAll,
      pendingInvitesClient,
      productsTotal,
      productsActive,
    ] = await Promise.all([
      countOf(orders.where("status", "==", "paid").where("deliveryStatus", "==", "pending")),
      countOf(orders.where("status", "==", "paid").where("deliveryStatus", "==", "shipped")),
      countAndSumOf(payouts.where("status", "==", "requested"), "amountPaise"),
      countAndSumOf(payouts.where("status", "==", "approved"), "amountPaise"),
      countOf(users.where("roles", "array-contains", "client").where("status", "==", "active")),
      countOf(users.where("status", "==", "suspended")),
      countOf(invites.where("status", "==", "pending")),
      countOf(invites.where("status", "==", "pending").where("role", "==", "client")),
      countOf(products),
      countOf(products.where("active", "==", true)),
    ]);

    const body: OverviewResponse = {
      ordersAwaitingDispatch,
      ordersInTransit,
      payoutsRequested,
      payoutsApproved,
      activeClients,
      suspendedUsers,
      // Admins manage client invites only, matching the scope of the invites GET.
      pendingInvites: isSuperadmin ? pendingInvitesAll : pendingInvitesClient,
      products: { total: productsTotal, active: productsActive },
    };

    // Only a Superadmin can act on configuration, so only they are shown it.
    if (isSuperadmin) {
      // M6.4 E4 (plan §7.3 Q5): the last completed financial year, if it had
      // delivered sales and its Special admin pool is neither paid nor closed.
      const [commissionDoc, ranksDoc, notRunYear] = await Promise.all([
        db.collection("settings").doc("commission").get(),
        // M6.3 (UX §2.9): the rank steps, server-only in `moneySettings/ranks`.
        db.collection("moneySettings").doc("ranks").get(),
        poolNotRunYear(),
      ]);

      const cfg = commissionDoc.exists ? commissionDoc.data() : undefined;
      const commissionValid = Boolean(
        cfg &&
          typeof cfg.overallPercentage === "number" &&
          cfg.distributions &&
          [1, 2, 3, 4, 5].every((n) => Array.isArray(cfg.distributions[`length${n}`]))
      );

      body.config = {
        commissionValid,
        rankSteps: storedSteps(ranksDoc.exists ? ranksDoc.data() : null).length,
        poolNotRunYear: notRunYear,
      };
    }

    return NextResponse.json(body);
  } catch (error: unknown) {
    // Never fall back to zeros: a silent 0 is indistinguishable from real data
    // and is the exact failure mode this endpoint exists to remove (I-30).
    const message = error instanceof Error ? error.message : "Unknown error";
    const needsIndex = /index/i.test(message);

    console.error("GET /api/admin/overview aggregation failed:", error);

    return NextResponse.json(
      {
        error: needsIndex
          ? `Overview could not be built because Firestore needs an index for one of its queries. ${message}`
          : `Overview could not be built: ${message}`,
        code: needsIndex ? "INDEX_REQUIRED" : "AGGREGATION_FAILED",
      },
      { status: 500 }
    );
  }
}
