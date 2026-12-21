import { NextResponse } from "next/server";
import { auth, db, FieldValue } from "@/lib/firebase-admin";
import { productGstBp } from "@/lib/gst";
import { findBasePrice, isSellableBase, lineCommissionBasePaise, notOnSaleYetError } from "@/lib/catalogue/base-prices";
import { MAX_SIZE_PRICE_PAISE, findOffer, findSize, isSizeId, isValidPackSize, packPricePaise } from "@/lib/catalogue/sizes";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import {
  createRazorpayOrder,
  isMockPaymentEnabled,
  resolveRazorpayConfig,
} from "@/lib/razorpay-server";

/** v0.5.3 fix 6: the most products one cart may hold. */
const MAX_CART_ITEMS = 50;

/** v0.5.3 fix 6: a document id from the body: a non-empty string of at most 128 characters, no "/". */
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");

// M6.4 E3a (plan §2.3, SI-30): each item names the size and the pack it was
// put in the cart with; `qty` is a number of packs.
type CartItem = { productId: string; sellerId: string; sizeId: string; packSize: number; qty?: unknown };

const isCartItem = (value: unknown): value is CartItem =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  isId((value as Record<string, unknown>).productId) &&
  isId((value as Record<string, unknown>).sellerId) &&
  isSizeId((value as Record<string, unknown>).sizeId) &&
  isValidPackSize((value as Record<string, unknown>).packSize);

const invalidRequest = () => NextResponse.json({ error: "Invalid request" }, { status: 400 });

/**
 * v0.5.3 fixes 6 and 7: a refusal this route words itself, returned as
 * written. Thrown inside the transaction before any write, so nothing is
 * written. Any other error is unknown: logged here, and answered generically.
 */
class CheckoutRefusal extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {
    super(String(body.error));
    this.name = "CheckoutRefusal";
  }
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const token = authHeader.split("Bearer ")[1];
    let decodedToken;
    try {
      decodedToken = await auth.verifyIdToken(token);
      // The rejection carries nothing the caller may see, so the binding is
      // unused. Dropping it (`catch {`) would change emitted code, which Q3
      // forbids in this file.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- see above
    } catch (error) {
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }
    const uid = decodedToken.uid;

    // v0.5.3 fix 6: the body's shape, before anything else. Malformed JSON or
    // anything but an object is "Invalid request"; the existing worded
    // refusals keep their text.
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return invalidRequest();
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) return invalidRequest();
    const { items, addressId } = body as { items?: unknown; addressId?: unknown }; // items: [{ productId, sellerId, sizeId, packSize, qty }]

    if (!items || !(items as { length?: unknown }).length || !addressId) {
      return NextResponse.json({ error: "Missing items or address" }, { status: 400 });
    }
    if (!Array.isArray(items)) return invalidRequest();
    if (items.length > MAX_CART_ITEMS) {
      return NextResponse.json({ error: `A cart can hold up to ${MAX_CART_ITEMS} products.` }, { status: 400 });
    }
    if (!isId(addressId) || !items.every(isCartItem)) return invalidRequest();

    // P1 (M5.1c §4.11): a client cannot buy their own listing. Checked here, before
    // any Firestore read, so a self-purchase costs nothing and writes nothing. A
    // cart is refused as a whole if even one item is the caller's own: partially
    // fulfilling it would silently change what the buyer asked for.
    //
    // This is the authoritative check. The UI also hides the caller's own listing,
    // but that is supplementary and cannot be relied on: a self-item may already
    // be sitting in a cart from before this rule existed.
    if (items.some((item: { sellerId?: string }) => item?.sellerId === uid)) {
      return NextResponse.json(
        { error: "You can't buy your own listing.", code: "SELF_PURCHASE" },
        { status: 400 }
      );
    }

    // v0.5.3 fix 7: fast-fail pre-check. The authoritative check is inside the
    // transaction (SI-7). After the self-purchase check, so that refusal still
    // reads nothing.
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    const mockMode = isMockPaymentEnabled();
    const rzpConfig = mockMode ? null : await resolveRazorpayConfig();
    if (!mockMode && !rzpConfig) {
      return NextResponse.json(
        {
          error: "Payment gateway is not configured yet. Ask Super Admin to set Razorpay keys in Payment gateway settings.",
          code: "GATEWAY_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    // This endpoint validates everything, calculates the total and creates a
    // pending purchase with its pending orders. Stock is NOT deducted until verification.
    const purchaseRef = db.collection("purchases").doc();

    const created = await db.runTransaction(async (t) => {
      // v0.5.3 fix 7 (SI-7, decision 1a): the caller first, an active client,
      // before any other read and any write.
      await requireActiveCallerInTxn(t, uid, { roles: ["client"] });

      // 1. The user's shipping address
      const addressDoc = await t.get(db.collection("users").doc(uid).collection("addresses").doc(addressId));
      if (!addressDoc.exists) {
        throw new CheckoutRefusal(404, { error: "Address not found" });
      }
      const addressData = addressDoc.data()!;
      const addressSnapshot = {
        id: addressDoc.id,
        name: addressData.name,
        street: addressData.street,
        city: addressData.city,
        state: addressData.state,
        postalCode: addressData.postalCode,
        country: addressData.country,
        phone: addressData.phone,
        isDefault: addressData.isDefault || false,
        createdAt: addressData.createdAt || FieldValue.serverTimestamp(),
        updatedAt: addressData.updatedAt || FieldValue.serverTimestamp(),
      };

      let grandTotalPaise = 0;
      const groupedBySeller: Record<string, FirebaseFirestore.DocumentData> = {};

      // 2. The products, listings and sellers
      for (const item of items) {
        const productDoc = await t.get(db.collection("products").doc(item.productId));
        if (!productDoc.exists) throw new CheckoutRefusal(400, { error: `Product ${item.productId} not found` });
        const pData = productDoc.data()!;
        if (!pData.active) throw new CheckoutRefusal(400, { error: `Product ${pData.name} is inactive` });
        // M6.4 E3a: the size must still be one of the product's sizes (Q21).
        const size = findSize(pData, item.sizeId);
        if (!size) throw new CheckoutRefusal(400, { error: `This size of ${pData.name} is no longer sold.` });
        // v0.7.0 (SI-29 amended, SI-35): the size's private base price, read
        // right after the product; it is checked below, with the price.
        const costsDoc = await t.get(db.collection("productCosts").doc(item.productId));

        const listingId = `${item.productId}_${item.sellerId}`;
        const listingDoc = await t.get(db.collection("productListings").doc(listingId));
        if (!listingDoc.exists) throw new CheckoutRefusal(400, { error: `Seller ${item.sellerId} does not list ${pData.name}` });
        const lData = listingDoc.data()!;
        if (!lData.active) throw new CheckoutRefusal(400, { error: `Listing for ${pData.name} is inactive` });
        // M6.4 E3a (SI-30): the seller's offer of this size, with the pack the
        // buyer chose; a changed pack is refused rather than repriced.
        const offer = findOffer(lData, item.sizeId);
        if (!offer || offer.active !== true) {
          throw new CheckoutRefusal(400, { error: `This size of ${pData.name} is no longer sold.` });
        }
        if (offer.packSize !== item.packSize) {
          throw new CheckoutRefusal(400, { error: `The pack for ${pData.name} changed. Check your cart.` });
        }

        // v0.5.1 fix 2 (SI-26): a whole number from 1 to 999, before any stock or price maths.
        const qty = item.qty as number;
        if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
          throw new CheckoutRefusal(400, { error: `Invalid quantity for ${pData.name}` });
        }

        // Stock check, in packs (no deduction here; verification re-checks and deducts)
        const available = offer.availablePacks || 0;
        if (available < qty) {
          throw new CheckoutRefusal(400, { error: `Insufficient stock for ${pData.name}. Available: ${available}, Requested: ${qty}` });
        }

        const sellerDoc = await t.get(db.collection("users").doc(item.sellerId));
        if (!sellerDoc.exists || sellerDoc.data()?.status !== "active") {
          throw new CheckoutRefusal(400, { error: `Seller for ${pData.name} is invalid` });
        }
        const sponsorId = sellerDoc.data()?.sponsorId || null;

        // M6.4 E3a (SI-30): the price comes from the catalogue only: the size
        // price × the pack quantity. `pricePaiseSnapshot` stays "the price per
        // qty unit", now a pack, so every `pricePaiseSnapshot × qty` reader holds.
        const unitPricePaise = size.pricePaise;
        if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0 || unitPricePaise > MAX_SIZE_PRICE_PAISE) {
          throw new CheckoutRefusal(400, { error: `Product ${pData.name} has no valid price` });
        }
        const pricePaise = packPricePaise(unitPricePaise, item.packSize);
        // M6.4 E2 (SI-29): a product without a valid GST rate isn't sellable.
        // Each line keeps its rate, so a later rate change never alters this order.
        const gstBp = productGstBp(pData);
        if (gstBp === null) {
          throw new CheckoutRefusal(400, { error: `Product ${pData.name} has no valid GST rate` });
        }
        // v0.7.0 (SI-29 amended, SI-35): a size without a valid base price
        // can't be sold. The line's commission base is the base price × the
        // pack × the packs, minus GST (floored, BigInt); the selling price
        // plays no part. It goes only into the private record below.
        const basePricePaise = findBasePrice(costsDoc.exists ? costsDoc.data() : undefined, size.id);
        if (!isSellableBase(basePricePaise, unitPricePaise)) {
          throw new CheckoutRefusal(400, { error: notOnSaleYetError(pData.name) });
        }
        const subtotal = pricePaise * qty;
        const lineBasePaise = lineCommissionBasePaise(basePricePaise!, item.packSize, qty, gstBp);
        grandTotalPaise += subtotal;

        if (!groupedBySeller[item.sellerId]) {
          groupedBySeller[item.sellerId] = {
            sellerId: item.sellerId,
            sponsorId: sponsorId,
            orderSubtotal: 0,
            orderCommissionBase: 0,
            commissionLines: [],
            items: []
          };
        }

        groupedBySeller[item.sellerId].orderSubtotal += subtotal;
        groupedBySeller[item.sellerId].orderCommissionBase += lineBasePaise;
        groupedBySeller[item.sellerId].items.push({
          productId: item.productId,
          nameSnapshot: pData.name,
          sizeId: size.id,
          sizeLabelSnapshot: size.label,
          unitPricePaiseSnapshot: unitPricePaise,
          packSize: item.packSize,
          pricePaiseSnapshot: pricePaise,
          qty,
          gstBp,
          lineTotalPaise: subtotal
        });
        groupedBySeller[item.sellerId].commissionLines.push({
          productId: item.productId,
          sizeId: size.id,
          basePricePaiseSnapshot: basePricePaise,
          packSize: item.packSize,
          qty,
          gstBp,
          lineBasePaise
        });
      }

      const pendingOrderId = mockMode
        ? `mock_order_${Date.now()}_${Math.floor(Math.random() * 1000)}`
        : `pending_rzp_${purchaseRef.id}`;

      // 3. The pending purchase and its pending orders, after every read
      t.set(purchaseRef, {
        buyerId: uid,
        amountPaise: grandTotalPaise,
        currency: "INR",
        status: "pending",
        paymentMethod: "razorpay",
        shippingAddressSnapshot: addressSnapshot,
        razorpayOrderId: pendingOrderId,
        ...(rzpConfig?.settlementBank ? { settlementBankSnapshot: rzpConfig.settlementBank } : {}),
        createdAt: FieldValue.serverTimestamp()
      });

      for (const sellerId in groupedBySeller) {
        const group = groupedBySeller[sellerId];
        const orderRef = db.collection("orders").doc();
        t.set(orderRef, {
          purchaseId: purchaseRef.id,
          buyerId: uid,
          sellerId: group.sellerId,
          sponsorId: group.sponsorId,
          items: group.items,
          amountPaise: group.orderSubtotal,
          currency: "INR",
          status: "pending",
          deliveryStatus: "pending",
          paymentMethod: "razorpay",
          shippingAddressSnapshot: addressSnapshot,
          createdAt: FieldValue.serverTimestamp()
        });
        // v0.7.0 (SI-35): the order's commission base, in a server-only record
        // no buyer, seller or admin can read; verify passes it to the commission helper.
        t.set(db.collection("orderCommissionBases").doc(orderRef.id), {
          orderId: orderRef.id,
          purchaseId: purchaseRef.id,
          commissionBasePaise: group.orderCommissionBase,
          lines: group.commissionLines,
          createdAt: FieldValue.serverTimestamp()
        });
      }

      return { grandTotalPaise, pendingOrderId };
    });

    if (!mockMode && rzpConfig) {
      try {
        const rzpOrder = await createRazorpayOrder({
          keyId: rzpConfig.keyId,
          keySecret: rzpConfig.keySecret,
          amountPaise: created.grandTotalPaise,
          receipt: purchaseRef.id,
          notes: {
            purchaseId: purchaseRef.id,
            buyerId: uid,
          },
        });
        await purchaseRef.update({ razorpayOrderId: rzpOrder.id });
        return NextResponse.json({
          purchaseId: purchaseRef.id,
          amountPaise: created.grandTotalPaise,
          razorpayOrderId: rzpOrder.id,
          keyId: rzpConfig.keyId,
          mode: "razorpay",
          message: "Checkout initialized",
        });
      } catch (rzpErr: unknown) {
        console.error("Razorpay order creation failed:", rzpErr);
        await purchaseRef.update({ status: "failed" }).catch(() => {});
        return NextResponse.json(
          { error: "Couldn't initialize Razorpay payment. Check Razorpay API keys and try again." },
          { status: 502 }
        );
      }
    }

    return NextResponse.json({
      purchaseId: purchaseRef.id,
      amountPaise: created.grandTotalPaise,
      razorpayOrderId: created.pendingOrderId,
      mode: "mock",
      message: "Checkout initialized"
    });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof CheckoutRefusal) {
      return NextResponse.json(error.body, { status: error.status });
    }
    // v0.5.3 fix 6: an unknown error is logged here and never sent to the client.
    console.error("Checkout init error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
