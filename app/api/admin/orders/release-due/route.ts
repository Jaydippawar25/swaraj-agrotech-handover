import { NextResponse } from "next/server";
import { db, Timestamp } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import { deliverOrderInTxn } from "@/lib/delivery-server";
import { validateDeliveryActor, validateDeliveryTransition } from "@/lib/order-transitions";
import {
  autoConfirmCutoffMillis,
  isDueForAutoConfirm,
  resolveAutoConfirmDays,
  usesUpdatedAtFallback,
} from "@/lib/delivery-config";

/**
 * M5.2 P4 — "Release due deliveries" (plan §4.1, Q2a, Q3a).
 *
 * A shipped order the buyer never confirmed is delivered by the system once
 * `settings/delivery.autoConfirmDays` have passed since it shipped. There is no
 * scheduler before M7, so an admin runs it from the overview.
 *
 * GET  → `{ due, dueViaFallback, autoConfirmDays }`, and writes nothing.
 * POST → releases up to 200 due orders, each in its own transaction, through
 *        the same delivery path as update-delivery (`deliverOrderInTxn`) with
 *        `deliveredBy: "system"` and `deliveredByUid` = the admin who ran it.
 *
 * Due orders come from two queries: (1) `shippedAt <= cutoff` (the new index),
 * and (2) paid, shipped orders with `updatedAt <= cutoff`, read in pages of 200
 * (M6.1 B6) and kept only when they have no `shippedAt` — the fallback for
 * orders shipped before M5.2.
 *
 * v0.5.1 fix 4 (SI-11, owner policy Q11): an order whose seller is the caller,
 * or on which the caller receives any commission, is never released by them;
 * it is skipped with the reason "caller earns commission".
 */

const ADMIN_ROLES = ["admin", "superadmin"] as const;
const RELEASE_CAP = 200;
const CALLER_EARNS = "caller earns commission";

type Candidate = { id: string; viaFallback: boolean };

async function readAutoConfirmDays(): Promise<number | null> {
  const snap = await db.collection("settings").doc("delivery").get();
  return resolveAutoConfirmDays(snap.exists ? snap.data() : undefined);
}

/** Fallback page size (M6.1 B6, I-42). */
const FALLBACK_PAGE = 200;

async function findDue(cutoffMillis: number): Promise<Candidate[]> {
  const paidShipped = db
    .collection("orders")
    .where("status", "==", "paid")
    .where("deliveryStatus", "==", "shipped");

  const direct = await paidShipped.where("shippedAt", "<=", Timestamp.fromMillis(cutoffMillis)).get();

  const candidates: Candidate[] = direct.docs.map((d) => ({ id: d.id, viaFallback: false }));
  const seen = new Set(candidates.map((c) => c.id));

  // M6.1 B6 (I-42, plan R6 Rev 8): the fallback reads only old paid, shipped
  // orders (`updatedAt <= cutoff`, index `orders (status, deliveryStatus,
  // updatedAt)`), in pages of 200 ordered by `updatedAt` with a cursor, and
  // keeps, in memory, those with no `shippedAt`. An order is never counted
  // twice: the direct query only finds orders that have `shippedAt`.
  const fallback = paidShipped.where("updatedAt", "<=", Timestamp.fromMillis(cutoffMillis)).orderBy("updatedAt");
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (;;) {
    const page = await (last ? fallback.startAfter(last) : fallback).limit(FALLBACK_PAGE).get();
    for (const d of page.docs) {
      const data = d.data();
      if (!seen.has(d.id) && usesUpdatedAtFallback(data) && isDueForAutoConfirm(data, cutoffMillis)) {
        seen.add(d.id);
        candidates.push({ id: d.id, viaFallback: true });
      }
    }
    if (page.docs.length < FALLBACK_PAGE) break;
    last = page.docs[page.docs.length - 1];
  }
  return candidates;
}

/** Pre-check shared by GET and POST: an active admin or superadmin. */
async function authorise(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller;
  const roles = caller.profile.roles;
  if (!roles.includes("admin") && !roles.includes("superadmin")) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: "Forbidden. Admin or Superadmin role required." }, { status: 403 }),
    };
  }
  return caller;
}

/** Fail closed: a stored value outside 1–30 (v0.5.1; was 0–30) is refused, never guessed at. */
function configInvalid() {
  return NextResponse.json(
    {
      error: "settings/delivery holds an invalid autoConfirmDays. Fix it on the commission settings page.",
      code: "DELIVERY_CONFIG_INVALID",
    },
    { status: 503 }
  );
}

export async function GET(request: Request) {
  try {
    const caller = await authorise(request);
    if (!caller.ok) return caller.response;

    const autoConfirmDays = await readAutoConfirmDays();
    if (autoConfirmDays === null) return configInvalid();

    const candidates = await findDue(autoConfirmCutoffMillis(Date.now(), autoConfirmDays));
    return NextResponse.json({
      due: candidates.length,
      dueViaFallback: candidates.filter((c) => c.viaFallback).length,
      autoConfirmDays,
    });
  } catch (error: unknown) {
    console.error("Release-due count error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const caller = await authorise(request);
    if (!caller.ok) return caller.response;

    const autoConfirmDays = await readAutoConfirmDays();
    if (autoConfirmDays === null) return configInvalid();

    // Computed once, on the server, and re-checked per order inside its transaction.
    const cutoffMillis = autoConfirmCutoffMillis(Date.now(), autoConfirmDays);
    const candidates = await findDue(cutoffMillis);
    const batch = candidates.slice(0, RELEASE_CAP);

    let released = 0;
    let releasedViaFallback = 0;
    let skipped = 0;
    const skippedReasons: Array<{ orderId: string; reason: string }> = [];
    const errors: Array<{ orderId: string; error: string }> = [];

    for (const candidate of batch) {
      try {
        const outcome = await db.runTransaction(async (t) => {
          // SI-7: the caller first, before any other read and any write.
          await requireActiveCallerInTxn(t, caller.uid, { roles: ADMIN_ROLES });

          const orderRef = db.collection("orders").doc(candidate.id);
          const txnOrderDoc = await t.get(orderRef);
          if (!txnOrderDoc.exists) return "skipped" as const;
          const txnOrderData = txnOrderDoc.data()!;

          // Re-checked on fresh data: still paid, still shipped, still past the
          // cutoff. A buyer or admin who confirmed in the meantime makes this a
          // no-op, which is what keeps a re-run idempotent.
          if (
            txnOrderData.status !== "paid" ||
            txnOrderData.deliveryStatus !== "shipped" ||
            !isDueForAutoConfirm(txnOrderData, cutoffMillis)
          ) {
            return "skipped" as const;
          }

          // Both checks, as for every delivery (§4.1).
          const transition = validateDeliveryTransition(txnOrderData.status, txnOrderData.deliveryStatus, "delivered");
          const permitted = validateDeliveryActor("system", "delivered");
          if (!transition.valid || !permitted.valid) return "skipped" as const;

          // v0.5.1 fix 4: the order's commissions, read before any write.
          if (txnOrderData.sellerId === caller.uid) return "caller-earns" as const;
          const commissionsSnap = await t.get(db.collection("commissions").where("orderId", "==", candidate.id));
          if (commissionsSnap.docs.some((d) => d.data().recipientId === caller.uid)) return "caller-earns" as const;

          await deliverOrderInTxn(
            t,
            { orderId: candidate.id, orderRef, txnOrderDoc, txnOrderData },
            { deliveredBy: "system", deliveredByUid: caller.uid }
          );
          return "released" as const;
        });

        if (outcome === "released") {
          released++;
          if (candidate.viaFallback) releasedViaFallback++;
        } else {
          skipped++;
          if (outcome === "caller-earns") skippedReasons.push({ orderId: candidate.id, reason: CALLER_EARNS });
        }
      } catch (error: unknown) {
        // A suspension or demotion of the caller mid-run stops the whole run.
        // Orders already released stay released; a re-run skips them.
        const mapped = callerErrorResponse(error);
        if (mapped) return mapped;
        console.error(`Release-due failed for order ${candidate.id}:`, error);
        errors.push({ orderId: candidate.id, error: error instanceof Error ? error.message : "Unknown error" });
      }
    }

    return NextResponse.json({
      released,
      releasedViaFallback,
      skipped,
      // v0.5.1 fix 4: present only when an order was skipped for a stated reason.
      ...(skippedReasons.length ? { skippedReasons } : {}),
      errors,
      remaining: candidates.length - batch.length,
      autoConfirmDays,
    });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("Release-due error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
