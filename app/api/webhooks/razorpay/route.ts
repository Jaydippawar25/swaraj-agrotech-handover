import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { generatePendingCommissionsForOrders } from "@/lib/commission-server";
import type { CommissionConfig } from "@/lib/types";
import { findOffer, itemSizeAndPack } from "@/lib/catalogue/sizes";
import { resolveRazorpayConfig, verifyWebhookSignature } from "@/lib/razorpay-server";

/**
 * Razorpay Server-to-Server Webhook (`payment.captured` / `order.paid`).
 * Guarantees paid product orders settle & deduct stock even if the customer closes
 * the browser tab before `/api/checkout/verify` runs on the client.
 */
export async function POST(request: Request) {
  try {
    const signature = request.headers.get("x-razorpay-signature") || "";
    const rawBody = await request.text();

    const rzpConfig = await resolveRazorpayConfig();
    if (!rzpConfig || !rzpConfig.webhookSecret) {
      return NextResponse.json({ error: "Webhook secret not configured." }, { status: 503 });
    }

    if (!verifyWebhookSignature({ rawBody, signature, secret: rzpConfig.webhookSecret })) {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
    }

    const payload = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            notes?: Record<string, string>;
          };
        };
      };
    };

    if (payload.event !== "payment.captured" && payload.event !== "order.paid") {
      return NextResponse.json({ ok: true, ignored: payload.event ?? "unknown" });
    }

    const paymentEntity = payload.payload?.payment?.entity;
    const razorpayOrderId = paymentEntity?.order_id || "";
    const razorpayPaymentId = paymentEntity?.id || "";
    const notesPurchaseId = paymentEntity?.notes?.purchaseId || "";

    if (!razorpayOrderId || !razorpayPaymentId) {
      return NextResponse.json({ ok: true, ignored: "missing_payment_ids" });
    }

    let purchaseId = notesPurchaseId;
    if (!purchaseId) {
      const lookup = await db
        .collection("purchases")
        .where("razorpayOrderId", "==", razorpayOrderId)
        .limit(1)
        .get();
      if (lookup.empty) {
        return NextResponse.json({ ok: true, ignored: "purchase_not_found" });
      }
      purchaseId = lookup.docs[0].id;
    }

    const outcome = await db.runTransaction(async (t) => {
      const purchaseRef = db.collection("purchases").doc(purchaseId);
      const purchaseDoc = await t.get(purchaseRef);
      if (!purchaseDoc.exists) return "missing";
      const pData = purchaseDoc.data()!;
      if (pData.status === "paid") return "already_paid";
      if (pData.status === "failed") return "already_failed";
      if (pData.razorpayOrderId && pData.razorpayOrderId !== razorpayOrderId) return "order_mismatch";

      const ordersSnap = await t.get(db.collection("orders").where("purchaseId", "==", purchaseId));
      if (ordersSnap.empty) return "no_orders";
      if (ordersSnap.docs.some((d) => d.data().status !== "pending")) return "order_not_pending";

      const privateBases = new Map<string, unknown>();
      for (const orderDoc of ordersSnap.docs) {
        const baseDoc = await t.get(db.collection("orderCommissionBases").doc(orderDoc.id));
        if (!baseDoc.exists) continue;
        const record = baseDoc.data()!;
        if (record.orderId !== orderDoc.id || record.purchaseId !== purchaseId) {
          return "invalid_commission_base";
        }
        privateBases.set(orderDoc.id, record.commissionBasePaise);
      }

      const listingRefsMap = new Map<string, {
        ref: FirebaseFirestore.DocumentReference;
        offers: Map<string, { packsNeeded: number; packSizes: Set<number> }>;
      }>();
      ordersSnap.forEach((orderDoc) => {
        const orderData = orderDoc.data();
        orderData.items.forEach((item: FirebaseFirestore.DocumentData) => {
          const listingId = `${item.productId}_${orderData.sellerId}`;
          if (!listingRefsMap.has(listingId)) {
            listingRefsMap.set(listingId, {
              ref: db.collection("productListings").doc(listingId),
              offers: new Map(),
            });
          }
          const { sizeId, packSize } = itemSizeAndPack(item);
          const offers = listingRefsMap.get(listingId)!.offers;
          if (!offers.has(sizeId)) offers.set(sizeId, { packsNeeded: 0, packSizes: new Set() });
          offers.get(sizeId)!.packsNeeded += item.qty;
          offers.get(sizeId)!.packSizes.add(packSize);
        });
      });

      const listingsData = new Map<string, FirebaseFirestore.DocumentData>();
      for (const [listingId, meta] of listingRefsMap.entries()) {
        const docSnap = await t.get(meta.ref);
        if (!docSnap.exists) return "listing_missing";
        listingsData.set(listingId, docSnap.data()!);
      }

      for (const [listingId, meta] of listingRefsMap.entries()) {
        const lData = listingsData.get(listingId)!;
        if (!lData.active) return "listing_inactive";
        for (const [sizeId, need] of meta.offers.entries()) {
          const offer = findOffer(lData, sizeId);
          if (!offer || offer.active !== true || need.packSizes.size !== 1 || !need.packSizes.has(offer.packSize)) {
            return "offer_changed";
          }
          if ((offer.availablePacks || 0) < need.packsNeeded) {
            return "insufficient_stock";
          }
        }
      }

      const configDoc = await t.get(db.collection("settings").doc("commission"));
      if (!configDoc.exists) return "commission_config_missing";
      const commissionSnapshot = configDoc.data() as CommissionConfig;
      const validDistributions =
        commissionSnapshot?.distributions &&
        [1, 2, 3, 4, 5].every((n) => Array.isArray((commissionSnapshot.distributions as Record<string, number[]>)[`length${n}`]));
      if (typeof commissionSnapshot?.overallPercentage !== "number" || !validDistributions) {
        return "commission_config_invalid";
      }

      const ordersForCommission = ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const commissionWrites = await generatePendingCommissionsForOrders(
        t,
        ordersForCommission,
        commissionSnapshot,
        privateBases
      );

      for (const [listingId, meta] of listingRefsMap.entries()) {
        const lData = listingsData.get(listingId)!;
        const packs: Record<string, number> = {};
        for (const [sizeId, need] of meta.offers.entries()) {
          packs[`offers.${sizeId}.availablePacks`] = findOffer(lData, sizeId)!.availablePacks - need.packsNeeded;
        }
        t.update(meta.ref, { ...packs, updatedAt: FieldValue.serverTimestamp() });
      }

      for (const cw of commissionWrites) {
        t.set(cw.ref, cw.data);
      }

      t.update(purchaseRef, {
        status: "paid",
        razorpayPaymentId,
        razorpayEventId: payload.event,
        ...(rzpConfig.settlementBank ? { settlementBankSnapshot: rzpConfig.settlementBank } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      ordersSnap.forEach((orderDoc) => {
        t.update(orderDoc.ref, {
          status: "paid",
          updatedAt: FieldValue.serverTimestamp(),
          commissionSnapshot,
        });
      });

      return "settled";
    });

    return NextResponse.json({ ok: true, outcome });
  } catch (error: unknown) {
    console.error("Razorpay webhook error:", error);
    return NextResponse.json({ error: "Webhook processing error." }, { status: 500 });
  }
}
