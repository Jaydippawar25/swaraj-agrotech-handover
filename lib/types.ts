import { Timestamp } from "firebase/firestore";

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  roles: ("superadmin" | "admin" | "client")[];
  sponsorId: string | null;
  status: "active" | "suspended";
  createdBy: string;
  createdAt: Timestamp | string | number;
  sponsorInviteToken: string;
  /** Set by PATCH /api/me/profile and the admin user PATCH. Additive (M5.1b). */
  updatedAt?: Timestamp | string | number;
  /** Model 1: tracks whether user has made at least one qualifying product purchase. */
  hasPurchased?: boolean;
  qualifyingPurchasePaise?: number;
}

export interface Invite {
  token: string;
  // null when the inviter is not client-capable: a sponsor must hold the
  // `client` role (M5.1a, decision D2), so admin-issued invites and all
  // `admin`-role invites are created sponsor-less.
  sponsorId: string | null;
  sponsorName: string;
  createdBy: string;
  status: "pending" | "consumed";
  expiresAt: Timestamp;
  consumedBy?: string;
  consumedAt?: Timestamp;
  role?: "client" | "admin";
}

export interface Product {
  id: string;              
  name: string;
  /** Legacy (M5.2 P6): the one price before sizes. Removed from the data by the M6.4 sizes migration; read only via productPricePaise. */
  pricePaise?: number;
  imageUrl: string;        
  category: string;
  active: boolean;
  createdBy: string;       
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** M6.4 E2 (SI-29): GST in basis points, 0–10000 (18% = 1800); read via productGstBp. Absent only before the GST migration: such a product isn't sellable. */
  gstBp?: number;
  /** M6.4 E2: the admin who last saved it (written by the product routes). */
  updatedBy?: string;
  /** M6.4 E3a (SI-30): 1–10 sizes in display order, each with its own price (lib/catalogue/sizes.ts). */
  sizes?: ProductSize[];
  /** M6.4 E3a: the lowest size price, derived by the server ("from ₹X"). */
  fromPricePaise?: number;
}

/** M6.4 E3a: one size of a product. `amount` and `unit` are null only for the migrated "Standard" size. */
export interface ProductSize {
  id: string;              // "sz_" + 8 base-36 characters, or "standard"; never reused
  amount: number | null;
  unit: "ml" | "l" | "g" | "kg" | "piece" | null;
  label: string;           // "100 ml", "1 l", "Standard"
  pricePaise: number;      // ₹0.01–₹1,00,000
  /** v0.7.0 (SI-35, additive): the size has a valid base price, so it can be sold. Written only by the product routes; never the value. Absent → not ready. */
  ready?: boolean;
}

/**
 * v0.7.0 (SI-35): `productCosts/{productId}`, server-only (catch-all deny).
 * Each size's base price: what the company pays for one unit, GST included,
 * whole paise, never above the size's selling price. Set by the superadmin
 * only, through the product routes; read by checkout and
 * `GET /api/admin/products/[id]/base-prices` (superadmin).
 */
export interface ProductCosts {
  sizes: Record<string, number>;
  updatedAt: Timestamp;
  updatedBy: string;
}

/**
 * v0.7.0 (SI-29 amended, SI-35): `orderCommissionBases/{orderId}`,
 * server-only (catch-all deny). Written by `checkout/init` with the order;
 * `checkout/verify` passes `commissionBasePaise` to the commission helper.
 */
export interface OrderCommissionBase {
  orderId: string;
  purchaseId: string;
  /** The sum of the lines' bases. */
  commissionBasePaise: number;
  lines: Array<{
    productId: string;
    sizeId: string;
    basePricePaiseSnapshot: number;
    packSize: number;
    qty: number;
    gstBp: number;
    /** floor(basePricePaiseSnapshot × packSize × qty × (10000 − gstBp) / 10000) */
    lineBasePaise: number;
  }>;
  createdAt: Timestamp;
}

/** M6.4 E3a: a seller's offer of one size: a pack of `packSize` units, stock in packs. */
export interface ListingOffer {
  packSize: number;        // 1–100
  availablePacks: number;  // 0–1,000,000
  active: boolean;
}

export interface ProductListing {
  id: string;              // composite or random, typically productId_sellerId
  productId: string;
  sellerId: string;
  sellerName: string;      // Snapshotted from seller's profile
  sponsorId: string | null; // Snapshotted from seller's profile
  active: boolean;         // controls if the client is currently selling this
  /** Legacy: the stock before sizes. Removed from the data by the M6.4 sizes migration. */
  availableQty?: number;
  /** M6.4 E3a (SI-30): one offer per size, keyed by the size id. */
  offers?: Record<string, ListingOffer>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Address {
  id: string;
  name: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
  isDefault: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CartItem {
  productId: string;
  sellerId: string;
  sellerName: string;
  sponsorId: string | null;
  qty: number;               // M6.4 E3a: packs
  pricePaiseSnapshot: number; // For M2 validation / display; M6.4 E3a: the pack price
  // M6.4 E3a (additive): the size and pack the line was added with.
  sizeId?: string;
  sizeLabel?: string;
  packSize?: number;
}

export interface Cart {
  id: string;              // usually matches buyer's uid
  buyerId: string;
  items: CartItem[];
  updatedAt: Timestamp;
}

export interface Purchase {
  id: string;
  buyerId: string;
  
  // M1 Note: Client-created Purchase financial values (amountPaise, paymentMethod) are
  // provisional foundation data only and are NOT authoritative payment records.
  // Authoritative payment verification will be implemented in M3 through trusted server-side logic.
  amountPaise: number;
  currency: "INR";
  /**
   * `pending` is written by `checkout/init` and `paid` by `checkout/verify`.
   * Nothing writes `failed`, but `checkout/verify` reads it as a guard, so it
   * stays (M5.1c, I-35).
   */
  status: "pending" | "paid" | "failed";
  /**
   * Only `razorpay` is written today (`checkout/init`). `simulated` and `wallet`
   * are reserved: mock payment is flagged by `isSimulated`, and wallet spend is a
   * pending business rule. Neither is written or read yet.
   */
  paymentMethod: "simulated" | "razorpay" | "wallet";
  
  shippingAddressSnapshot?: Address;
  
  isSimulated?: boolean;
  razorpayEventId?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  createdAt: Timestamp;
  paidAt?: Timestamp;
  /** M5.2 P5: the sum of this purchase's refunded orders (mock refunds until M7). */
  refundedPaise?: number;
}

export interface OrderItem {
  productId: string;
  nameSnapshot: string;          
  pricePaiseSnapshot: number;    
  qty: number;                   
  // M6.4 E3a (SI-30, additive): absent on older orders, which read as "standard", pack 1.
  sizeId?: string;
  sizeLabelSnapshot?: string;
  unitPricePaiseSnapshot?: number; // the size price
  packSize?: number;               // pricePaiseSnapshot is the pack price, qty the packs
  // M6.4 E2 (SI-29, additive): snapshots at checkout; absent on older orders.
  gstBp?: number;                // the product's GST rate in basis points
  lineTotalPaise?: number;       // pricePaiseSnapshot × qty
  /** Legacy (M6.4 to v0.6.0 only): floor(lineTotalPaise × (10000 − gstBp) / 10000). Not written from v0.7.0; the base is private (OrderCommissionBase). */
  commissionBasePaise?: number;
}

export interface Order {
  id: string;
  purchaseId: string;            // Links back to parent Purchase
  buyerId: string;               
  sellerId: string;              // Distinct seller from the listing
  sponsorId: string | null;      // Snapshotted from seller's sponsorId; strictly validated
  
  // M1/M2/M3 Note: A seller-specific Order may eventually contain multiple line items 
  // belonging to that seller. M1 rules currently restrict this to 1 item to enable 
  // deterministic listing validation in Firestore rules.
  items: OrderItem[];
  
  amountPaise: number;           // Subtotal for this specific seller's items
  /** Legacy (M6.4 to v0.6.0 only; SI-29): the sum of the items' commission bases. Not written from v0.7.0 (OrderCommissionBase); absent before M6.4 (the pool then uses amountPaise). */
  commissionBasePaise?: number;
  currency: "INR";
  status: "pending" | "paid" | "failed" | "cancelled" | "refunded"; 
  deliveryStatus: "pending" | "shipped" | "delivered";
  paymentMethod: "simulated" | "razorpay" | "wallet";
  shippingAddressSnapshot?: Address;               
  createdAt: Timestamp;
  updatedAt?: Timestamp;
  // M5.2 P4 (additive): written by update-delivery and release-due.
  shippedAt?: Timestamp;
  deliveredAt?: Timestamp;
  deliveredBy?: "buyer" | "admin" | "system";
  deliveredByUid?: string;       // the caller; for "system", the admin who ran release-due
  refundedAt?: Timestamp;        // M5.2 P5: set when status becomes "refunded"
}

// Wallet, payouts and rewards. Shipped in M4 and M5; every document below is
// server-written only, and `firestore.rules` denies all client writes.

export interface Wallet {
  id: string;              // uid
  balancePaise: number;
  updatedAt: Timestamp;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  /**
   * Exactly the values the server writes (M5.1c, I-35; M6.3 B5 adds the last two):
   *   - `commission`  - `lib/wallet-server.ts` credits an available commission;
   *   - `withdrawal`  - `POST /api/payouts/request` debits the wallet;
   *   - `reversal`    - `POST /api/admin/payouts/process` refunds a rejected payout;
   *   - `rank_reward` - `creditWalletEntry` credits an approved rank reward;
   *   - `admin_pool`  - `creditWalletEntry` credits a Special admin pool share.
   * `"purchase"` was listed here but no code has ever written it; wallet spend is
   * still a pending business rule (see `docs/ARCHITECTURE.md`). Add it back when,
   * and only when, something writes it.
   */
  type: "commission" | "withdrawal" | "reversal" | "rank_reward" | "admin_pool";
  amountPaise: number;
  /**
   * An orderId for `commission`, a payoutId for `withdrawal` and `reversal`,
   * the `rankRewards` id for `rank_reward`, and for `admin_pool` the month
   * (`yyyy-mm`) of a monthly run before M6.4 or the financial year
   * (`FY2025-26`) of a yearly one (M6.4 E4).
   */
  referenceId: string;
  /** M6.3 (plan Rev 5): an optional display snapshot, e.g. the rank name or the pool month. */
  label?: string;
  createdAt: Timestamp;
}

/**
 * The masked destination stored on a payout at request time (M5.1b §7.4, Q4b).
 * Never carries the full account number — see `BankDetailsView`.
 */
export interface BankSnapshot {
  holderName: string | null;
  ifsc: string | null;
  last4: string | null;
}

export interface Payout {
  id: string;
  userId: string;
  amountPaise: number;
  status: "requested" | "approved" | "completed" | "rejected";
  bankRef?: string;
  /** Additive (M5.1b). Absent on payouts requested before this slice. */
  bankSnapshot?: BankSnapshot;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/**
 * What the owner is allowed to see of their own bank account (M5.1b §7.2, Q5).
 *
 * This is the **only** shape any API returns for `bankAccounts/{uid}`. The
 * account number is stored server-side and never leaves it; `confirmAccountNumber`
 * is a request-only field and is never stored.
 */
export interface BankDetailsView {
  holderName: string;
  last4: string;
  ifsc: string;
  bankName: string | null;
  /** Millis, or null immediately after a write (the server timestamp resolves on read). */
  updatedAt: number | null;
}

export interface CommissionConfig {
  /** Model selector: "model1" for Swaraj 2-stage (10% direct + 10% 5-person chain bonus), "legacy" for multi-split. Defaults to "model1". */
  model?: "model1" | "legacy";
  /** Model 1: Direct referral commission percentage (default: 10). */
  directPercentage?: number;
  /** Model 1: Chain completion bonus percentage (default: 10). */
  chainBonusPercentage?: number;
  /** Model 1: Depth of independent chain required for completion bonus (default: 5). */
  chainDepth?: number;
  /** Model 1: Initial direct referral limit eligible for direct commission (default: 30). */
  initialDirectLimit?: number;
  /** Model 1: Number of completed 5-member chains required to unlock more direct referral slots (default: 10). */
  completedLegsRequired?: number;
  /** Model 1: Number of additional direct referral slots unlocked per milestone (default: 10). */
  slotsUnlockedPerMilestone?: number;
  overallPercentage: number;
  distributions: {
    length1: number[];
    length2: number[];
    length3: number[];
    length4: number[];
    length5: number[];
  };
  updatedAt: Timestamp | string | number;
  updatedBy: string;
}

export interface CommissionRecord {
  id: string; // comm_{orderId}_{recipientId}
  orderId: string;
  purchaseId: string;
  sellerId: string;
  buyerId: string;
  recipientId: string;
  sponsorPosition: number; // 1 = Seller, 2 = Sponsor 1, etc.
  orderTotalPaise: number;
  /** Legacy (M6.4 to v0.6.0 only; SI-29): the base the pool was computed from. Not written from v0.7.0 (SI-35). */
  commissionBasePaise?: number;
  commissionPoolPaise: number;
  amountPaise: number;
  /**
   * `reversed` is kept deliberately: `/store/commissions` reads it, and refunds
   * (M5.2) will write it. Nothing writes it today.
   */
  status: "pending" | "available" | "reversed";
  createdAt: Timestamp | string | number;
  availableAt: Timestamp | string | number | null;
  reversedAt: Timestamp | string | number | null;
  snapshot: {
    overallPercentage: number;
    distributionUsed?: number[];
    model?: string;
    commissionType?: "direct" | "chain_completion";
    legChildId?: string;
    directPercentage?: number;
    bonusPercentage?: number;
    chainDepth?: number;
  };
  /** Model 1: Commission category. */
  commissionType?: "direct" | "chain_completion";
  /** Model 1: The direct child user ID whose leg triggered the chain completion bonus. */
  legChildId?: string;
}

export interface ChainCompletionRecord {
  id: string; // `chain_${sponsorId}_${legChildId}`
  sponsorId: string;
  legChildId: string;
  completedAt: Timestamp | string | number;
  triggerOrderId: string;
  triggerBuyerId: string;
  bonusPaise: number;
  qualifyingBasePaise: number;
}



// M6.3 A2 — delivery statistics. Server-only collections (catch-all deny),
// written by `recordDeliveryStats` inside the delivery transaction and by the
// backfill script, with the shapes in `lib/delivery-stats-rules.mjs`.

/** `deliveryStats/order_{orderId}`: one marker per delivered order (SI-21). */
export type DeliveryStatsMarker =
  | {
      orderId: string;
      buyerId: string;
      sellerId: string;
      amountPaise: number;
      /** M6.4 E4: the financial year the sale counts for (absent on markers written before M6.4). */
      fy?: string;
      createdAt: Timestamp;
    }
  | {
      skipped: true;
      reason: "missing-buyerId" | "missing-sellerId" | "invalid-amountPaise";
      createdAt: Timestamp;
    };

/** `memberActivity/{buyerId}`: the buyer's first delivered order; never updated after. */
export interface MemberActivity {
  firstDeliveredAt: Timestamp;
  firstOrderId: string;
}

/** `sellerTotals/{sellerId}`: delivered sales since joining (Part B's lifetime sales). */
export interface SellerTotals {
  deliveredSalesPaise: number;
  deliveredOrders: number;
  updatedAt: Timestamp;
}

// M6.4 E4 — the yearly Special admin pool. Server-only collections (catch-all deny).

/** `sellerYearTotals/{fy}_{sellerId}`: a seller's delivered sales in one financial year. */
export interface SellerYearTotals {
  fy: string;
  sellerId: string;
  deliveredSalesPaise: number;
  deliveredOrders: number;
  updatedAt: Timestamp;
  /** Only on the dev QA year written by `m64-qa-fy-seed.mjs` (plan §7.3, Q6). */
  demoSeed?: true;
}

/** `chainSalesInputs/state`: bumped by a sponsor change and the backfill, so a stale pool preview is refused. */
export interface ChainSalesInputs {
  version: number;
}

/** `adminPoolYears/{fy}`: one financial year's pool, locked once approved or closed. */
export interface AdminPoolYear {
  fy: string;
  status: "draft" | "approved" | "closed";
  netProfitPaise: number | null;
  version: number;
  /** The preview, with its settings snapshot, chain sales, recipients and bands (plan §2.4.4). */
  preview: Record<string, unknown> | null;
  /** The approved run's full snapshot. */
  approved?: Record<string, unknown>;
  approvedAt?: Timestamp;
  approvedBy?: string;
  /** Close without paying (plan §7.3, Q5). */
  closedReason?: string;
  closedAt?: Timestamp;
  closedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  updatedBy: string;
}

// M6.3 "Shared" — superadmin money settings and their change log (SI-25).

/** The `moneySettings/{name}` documents. */
export type MoneySettingName = "ranks" | "adminPool";

/** `moneySettingsLog/{auto}`: one entry per settings write, in the same transaction. */
export interface MoneySettingsLogEntry {
  setting: MoneySettingName;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  byUid: string;
  at: Timestamp;
  /** Required by the caller when a hand-list entry is removed (UX §2.6.4). */
  reason?: string;
}
