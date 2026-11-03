# Architecture — Swaraj Agrotech

**Working title:** Swaraj Agrotech
**Type:** Client-to-client marketplace with multi-level commission, wallet, rank rewards, and admin management
**Status:**
M1      ✅ COMPLETE
M1.1    ✅ COMPLETE
M2      ✅ COMPLETE
M3      ✅ COMPLETE
M3.1    ✅ COMPLETE
M4      ✅ COMPLETE
M5      ✅ COMPLETE
M5.1a   ✅ COMPLETE (Security & Data Integrity)
M5.1b   ✅ COMPLETE (Role Workspaces, Navigation & Settings)
M5.1c   ✅ COMPLETE (Cleanup, Robustness & Docs Consolidation) — `v0.3.4`
M5.2    ✅ COMPLETE (Order Integrity) — `v0.3.5`, owner short QA passed on dev (2026-10-01)
M6.1    ✅ COMPLETE (Reports & Analytics, list pagination, client invites) — `v0.4.0`, owner QA passed on dev (2026-10-03)
M6.2    ✅ COMPLETE (Client change requests, Part 1: photo field, catalogue, video intro) — `v0.4.1`, patch `v0.4.2` (tagged locally)
M6.3    ✅ COMPLETE (Client change requests, Part 2: ranks and the Special admin pool) — `v0.5.0`, final owner QA passed on dev (2026-10-16), tagged locally, not pushed
v0.5.1  Security and money-path fixes from the `v0.5.0` diagnosis (section 6I) — merged and tagged locally, owner QA passed on dev (2026-10-21), not pushed
v0.5.2  Tidy tables, the Users table redesign, who joined through your invite (section 6J) — merged and tagged locally, owner QA passed on dev (2026-10-21), not pushed
v0.5.3  Security and correctness patch from the `v0.5.2` diagnosis (section 6K) — merged and tagged locally, owner QA passed on dev (2026-10-22), not pushed
M6.4    ✅ COMPLETE (roles, GST, sizes and packs, the yearly Special admin pool with bands, leaderboards; section 6L) — `v0.6.0`, merged as `6326b42` and tagged locally, final owner QA passed on dev (2026-10-26), not pushed
v0.7.0  ✅ COMPLETE (a base price per size; commission on the base price minus GST; base prices private; section 6M) — `v0.7.0`, merged as `091d3a6` and tagged locally, owner QA passed on dev (2026-10-28), not pushed
M7      PLANNED (first milestone permitted to touch production) — `v1.0.0`
v1.1    PLANNED after launch (WhatsApp, buyer refund requests, Crop Scanner, invite share)

---

## 1. What we are building

A web application where clients sell products to other clients and earn commission. The Superadmin and Admins maintain the global product catalogue and set prices. Clients act as buyers and sellers in a true **Client-to-Client (C2C) Marketplace**. Products are paid for online through **Razorpay** (or wallet balance, pending business rule). Every paid and delivered sale creates a commission pool that is split up a chain of sponsors (up to 5 people). Earnings land in the seller's **wallet**, which can be withdrawn to a bank account or used to buy more products. Members earn **ranks** as their whole team grows (each rank step pays money into the wallet or a gift, after superadmin approval), and qualifying admins ("Special admins") share a yearly slice of the company's net profit, split across five bands by their chain sales (M6.3 section 6H; yearly since M6.4, section 6L). Products carry a GST rate and are sold in sizes and packs (M6.4). Almost everything is configurable from a Superadmin settings panel.

The platform is a web-first Next.js application, which will eventually be wrapped in a Flutter native WebView for Android and iOS app stores.

---

## 2. The three roles

| Role | Can do | Notes |
|---|---|---|
| **Superadmin** | Highest authority. Manage configuration, approve payouts, **change sponsor relationships**, view full analytics. | The owner account. |
| **Admin** | Manage products, view dashboards, day-to-day operations. | Cannot change sponsors or configs. |
| **Client** | Browse catalog, buy products, sell products, earn commission, withdraw/spend wallet. | The buyers and sellers. |

**Important:** Roles overlap. An **Admin + Client** account (`roles: ["admin", "client"]`) can perform permitted admin functions *and* client buying/selling functions.

**Since M6.4 there are exactly three role sets (SI-28):** `["client"]`, `["admin","client"]` and
`["superadmin"]`. Admin-only accounts no longer exist: an admin invite creates `["admin","client"]`,
the role editor offers Client or Admin + client, and the dev data was migrated (`m64-roles`).
`["superadmin"]` is set in the Firebase console only (SI-2).

**"Special admin" is not a role (M6.3).** It is computed live for an active **admin + client** who is
not a superadmin and whose **chain sales for the financial year** reach the threshold, or who is
added by hand, and who isn't kept out by hand (M6.4, section 6L). Nothing is stored on the user; it
shows as a badge.

---

## 3. The Marketplace & Order Architecture

### 3.1 Client-to-Client (C2C)
- The global product catalogue and base prices are set by Superadmins/Admins.
- **Clients sell those products to other clients.** 
- Any client can buy from any client. There are no sponsor-chain restrictions on purchasing.
- A **ProductListing** links a `productId` to an authorized `sellerId`. A buyer cannot arbitrarily forge a seller's identity; they must buy from an authorized listing.

### 3.2 Multi-Seller Cart & Orders
A single customer's cart can contain products sold by multiple different client sellers.

```text
Cart
  ├── Item A → Seller A
  ├── Item B → Seller B
  └── Item C → Seller C
```

To maintain independent traceability for commissions, refunds, and delivery, checkout results in a parent **Purchase** containing seller-specific child **Orders**.

```text
Parent Purchase (e.g., P001 - The single Razorpay transaction)
        │
        ├── Order O001 → Seller A
        ├── Order O002 → Seller B
        └── Order O003 → Seller C
```

---

## 4. The Commission Engine

All commission math runs **securely on the server** (never in the browser) and releases only **after payment is confirmed and the order is delivered** — and since M5.2, "delivered" is confirmed by the buyer, an admin, or the auto-confirm run, never by the seller (section 4.4).

### 4.1 The Chain & Distribution
- The commission pool is distributed to a maximum of **5 people**, including the seller.
- Example: Chain `A → B → C → D → E → F → G`. If G sells, only `G, F, E, D, C` receive commission.
- **Short Chains:** If fewer than 5 people exist (e.g., `A → B → C`, and C sells), the *entire* commission pool is distributed among `A, B, C`. The full pool must be exhausted among the available chain.
- **The 18% five-person chain is unchanged by M6.3** (owner answer, 2026-10-14). Of the client's
  30% split, 18% is this chain; 6–8% is the Special admin pool (section 6H); the two 2% parts wait
  on the client (M6.4). `lib/commission-engine.ts`, `lib/commission-server.ts`,
  `creditCommissionToWallet` and every commission and chain test are byte-identical to `v0.4.2`.

### 4.2 Configuration
Superadmin configures the pool size and separate distribution percentages for 1, 2, 3, 4 and
5-person chains. Each distribution must total exactly **100%**, and since M5.2 (I-39) every
percentage must be a **whole number**: `POST /api/admin/commission-config` refuses a decimal with
`400 NON_INTEGER_PERCENTAGE` before any transaction, so the engine's exact `=== 100` check is always
safe.

The config lives in `settings/commission` and has this shape (`CommissionConfig`,
`lib/types.ts:230`):

```ts
{
  overallPercentage: number,          // the pool, as a % of the order total
  distributions: {
    length1: number[],                // e.g. [100]
    length2: number[],                // e.g. [60, 40]
    length3: number[],
    length4: number[],
    length5: number[],
  },
  updatedAt, updatedBy
}
```

`calculateCommissionPool(orderTotalPaise, overallPercentage)` floors the pool
(`lib/commission-engine.ts:61`), and `distributions.length{N}` is selected by chain length, with a
chain longer than 5 falling back to `length5` (`lib/commission-engine.ts:70-76`). The distribution
array's length must equal the number of recipients, or the call throws
(`lib/commission-engine.ts:24`).

**The names matter.** Earlier handoff notes called these arrays `level1`–`level5`; the code has
always used `distributions.length1`–`length5`, and so does the API
(`app/api/admin/commission-config/route.ts`).

### 4.3 Refunds before delivery (M5.2, P5)

A **superadmin** can refund a **paid** order whose delivery is still **pending or shipped**. Until M7
payments are mock, so every refund is a **recorded mock refund** (`provider: "mock"`): nothing moves
real money.

`POST /api/admin/orders/refund`, body `{ orderId, reason }`:
- **Before any transaction:** superadmin only (403 otherwise); `orderId` a non-empty string without
  `/` (400 `INVALID_ORDER_ID`); `reason` trimmed to 3–200 characters (400 `INVALID_REASON`).
- **One transaction, every read before any write:**
  1. the caller, re-read as an active superadmin (SI-7);
  2. `refunds/refund_{orderId}` — if it exists, the route returns `200 { refund, alreadyRefunded: true }`
     with no writes. This comes **before** any status check, so a retry after success is idempotent
     and never a 409;
  3. the order — missing → 404; `validateRefund` (paid, delivery pending or shipped) or a
     non-integer amount → `409 REFUND_NOT_ALLOWED`;
  4. its commissions — every one must still be `pending`, or `409 REFUND_NOT_ALLOWED` (zero
     commissions is fine);
  5. the purchase — missing → `409 PURCHASE_MISSING`;
  6. each listing (`{productId}_{sellerId}`) — a missing listing is skipped and recorded, not refused.
- **Writes:** the order → `status: "refunded"`, `refundedAt`, `updatedAt`; each commission →
  `status: "reversed"`, `reversedAt`; each existing listing → `availableQty += qty`, `updatedAt`;
  `refunds/refund_{orderId}` → `{ orderId, purchaseId, buyerId, sellerId, amountPaise, reason,
  refundedBy, provider: "mock", stockRestored, stockSkipped, createdAt }`; the purchase →
  `refundedPaise += amountPaise`.
- **No wallet, rank, delivery-statistics or payout document is read or written.** Before delivery
  nothing was ever credited — commissions are still pending, and the delivery statistics (which make
  the buyer an active member, section 6H) are recorded only on delivery — so there is nothing to
  claw back (SI-12).

A refunded order can no longer be delivered: update-delivery refuses it (the sequence check needs
`status == "paid"`), and release-due never selects it. Its commissions show as **Reversed** on
`/store/commissions`, muted and struck through. The `refunds` collection is **server-only**
(`firestore.rules`: `allow read, write: if false`).

**Cancellation is unchanged.** Only an **unpaid** order can be cancelled (`validateCancellation`); a
paid one is refunded instead. The dead paid-order stock branch in `orders/cancel` was removed in M5.2
(it could never run).

**Out of scope until M7:** refunds **after** delivery and the clawback they need (wallet debits, and
what to do with delivery statistics, ranks and rewards that the delivery produced), real Razorpay
refunds and webhooks, and a buyer "request refund" flow (v1.1, with notifications).

### 4.4 Delivery confirmation (M5.2, P4)

**A seller never releases their own commission.** Marking an order delivered releases every
commission in the chain and counts the buyer as an active member of their sponsors' teams (M6.3), so
it is confirmed by the other side.

| Caller (derived server-side, in the transaction, after the caller read) | Mark **shipped** | Confirm **delivered** |
|---|---|---|
| The order's **seller** — *even if they also hold an admin or superadmin role* | ✅ | ❌ 403 |
| An **admin or superadmin** who is not the seller and earns no commission on the order | ✅ | ✅ `deliveredBy: "admin"` |
| An admin who is a **recipient of any commission** on the order (v0.5.1) | ✅ | ❌ 403 `CALLER_EARNS_COMMISSION` |
| The **buyer** — *even if they also hold an admin or superadmin role* (v0.5.3) | ❌ 403 | ✅ `deliveredBy: "buyer"` |
| **Auto-confirm** (release-due, run by an admin who earns nothing on the order) | — | ✅ `deliveredBy: "system"` |
| Anyone else | ❌ 403 | ❌ 403 |

Nothing in the request body chooses the actor (`deriveDeliveryActor`). `POST
/api/orders/update-delivery` checks, in order: the actor exists (403), the sequence
(`validateDeliveryTransition`, 400), and the actor for the step (`validateDeliveryActor`, 403).
**Since v0.5.1 (owner policy Q11, SI-11):** for a `delivered` step by an admin who is not the
order's buyer, it then reads the order's commissions (any status) inside the transaction, before any
write, and refuses with **403 `CALLER_EARNS_COMMISSION`** if the caller is the seller or a recipient
of any of them. The buyer's own confirmation is unchanged, including a buyer who is also an admin.
**Since v0.5.3** `deriveDeliveryActor` checks seller, then buyer, then admin: a buyer who also holds
an admin role is the buyer of their own purchase, so marking it shipped is refused (403) and their
confirmation records `deliveredBy: "buyer"` (it used to derive as `admin`).
`shipped` writes `shippedAt`; `delivered` writes `deliveredAt`, `deliveredBy` and `deliveredByUid`.
The delivered path lives in `lib/delivery-server.ts` (`deliverOrderInTxn`), shared with release-due;
it is the v0.3.4 branch moved verbatim, so the commission crediting reads and writes are unchanged.
**M6.3** swapped one call at the same point: the units-sold `creditRewardProgress` is gone and
`recordDeliveryStats` runs after the commission credits (section 6H, SI-21).

**Auto-confirm.** A shipped order the buyer never confirms becomes **due** `autoConfirmDays` after it
shipped. `settings/delivery` holds `{ autoConfirmDays, updatedAt, updatedBy }`: a whole number
**1–30** (v0.5.1, owner decision 2; was 0–30), **default 7** when the document is missing, edited by the superadmin on `/admin/commission`
through `GET`/`POST /api/admin/delivery-config`. There is no scheduler before M7, so an admin runs
**"Release now"** on the overview:

- `GET /api/admin/orders/release-due` (admin or superadmin) returns `{ due, dueViaFallback,
  autoConfirmDays }` and writes nothing.
- `POST` releases up to **200** due orders per call (`remaining` reports the rest), each in **its
  own transaction**: the caller first (SI-7), then the order re-read and re-checked (still paid,
  still shipped, still past the cutoff), then the shared delivery path with `deliveredBy: "system"`
  and `deliveredByUid` = the admin. A re-run is a no-op; one order's failure does not stop the rest.
  **Since v0.5.1:** an order whose seller is the caller, or on which the caller receives any
  commission (read inside the order's transaction, before any write), is **skipped**: it counts in
  `skipped` and is listed in `skippedReasons: [{ orderId, reason: "caller earns commission" }]`,
  a key present only when such a skip happened.
- Due orders come from two queries: `status == paid, deliveryStatus == shipped, shippedAt <= cutoff`
  (index `orders (status, deliveryStatus, shippedAt)`), and — for orders shipped before M5.2, which
  have no `shippedAt` — `status == paid, deliveryStatus == shipped, updatedAt <= cutoff` (the
  **updatedAt fallback**; index `orders (status, deliveryStatus, updatedAt)`), read in pages of 200
  by `updatedAt` with a cursor since M6.1 (I-42), keeping only orders with no `shippedAt`.
  `cutoff = now − autoConfirmDays × 24h`, computed on the server.
- A stored `autoConfirmDays` outside 1–30 makes release-due refuse with `503
  DELIVERY_CONFIG_INVALID` rather than guess. Since v0.5.1 that includes a stored **0**: release-due
  refuses until the superadmin saves a valid value, and `/admin/commission`'s delivery card says the
  stored value is invalid and releasing is paused.

> **No more `autoConfirmDays = 0` (v0.5.1).** With 0, an order was due the moment it shipped, so an
> admin who was also the seller could mark their own order shipped and release it at once. The
> minimum is now 1 day, and release-due never releases an order whose commission the caller earns.

---

## 5. Wallet, Payments & Ranks

### Payments (Money In)
- **M3**: Trusted server-side checkout, authoritative price/stock validation, atomic inventory deduction, Purchase/Order creation, mock/test payment flow, and order lifecycle foundation.
- **M7 (Production)**: Real production Razorpay cryptographic verification and production webhook configuration are intentionally deferred until the client's production Razorpay account is connected.
- Pending business decision: Can a single order combine Wallet + Razorpay?

### Wallet (Money Out & Spend)
- Commission lands in the **wallet**.
- Balance can be withdrawn to a bank account. **Only a Superadmin may approve, reject or complete a
  payout** (SI-8, `app/api/admin/payouts/process/route.ts:18` and `:31`). Admins may view the queue
  but see no action buttons.
- **Spending the wallet on new products is still a pending business rule** — no checkout path
  accepts wallet balance as payment today.

### Wallet credits and the transaction types (M6.3)
Every wallet credit is a `walletTransactions/{id}` document with a **deterministic id**, written
read-before-write in a transaction, together with `wallets/{uid}.balancePaise` incremented.
`lib/wallet-server.ts` holds the two credit helpers:
- **`creditCommissionToWallet`** (M4, unchanged): id `wallet_txn_comm_{commissionId}`, type
  `commission`.
- **`creditWalletEntry(t, db, { id, userId, type, amountPaise, referenceId, label? })`** (M6.3 B5):
  the one helper for every other credit. `type` is `rank_reward` or `admin_pool`; `amountPaise` a
  safe integer > 0; `id`, `userId` and `referenceId` non-empty with no `/`. If the transaction
  document exists it returns `null` (exactly once, SI-23); otherwise it returns the writes (the
  document, then the balance), exactly like `creditCommissionToWallet`. `label` is an optional
  display snapshot.

`WalletTransaction.type` (`lib/types.ts:179`, I-35) is exactly one of five:

| Type | Written by | Id | `referenceId` | Wallet page label |
|---|---|---|---|---|
| `commission` | `creditCommissionToWallet` | `wallet_txn_comm_{commissionId}` | the commission | "Commission for order …" |
| `withdrawal` (negative) | `POST /api/payouts/request` | `wallet_txn_payout_{payoutId}` | the payout | "Withdrawal request" |
| `reversal` | `POST /api/admin/payouts/process` (a rejected payout) | `wallet_txn_refund_{payoutId}` | the payout | "Refund: withdrawal rejected …" |
| `rank_reward` | `approveReward` (section 6H) | `wallet_txn_rank_{uid}_{stepId}` | the `rankRewards` id | "Rank reward: {label}" (the rank name) |
| `admin_pool` | `approveRun` (monthly, section 6H, before M6.4) and the yearly approve (section 6L) | `wallet_txn_adminpool_{yyyy-mm}_{uid}` (monthly) or `wallet_txn_adminpool_{fy}_{uid}` (yearly, e.g. `FY2025-26`) | the month `yyyy-mm`, or the FY | "Special admin pool, {label}" (e.g. "September 2026", "FY 2025–26") |

Withdrawals and payouts treat the two new types like any credit. The reports' `WALLET_TYPES`
(`lib/reports/metrics.ts`) lists all five: `walletMovement` counts `commission`, `reversal`,
`rank_reward` and `admin_pool` as credits (each ≥ 0, in its own `byType` row) and `withdrawal` as
the only debit, and any other type is still a `ReportDataError` (I-30). `/store/reports` labels the
five rows "Commission credit", "Withdrawal", "Payout reversal", "Rank reward" and "Special admin
pool".

### Ranks (M6.3; replaced the M5 units-sold rewards)
A member's rank follows the number of **active members in their whole team**; each rank step pays
money into the wallet or a gift, once, after superadmin approval. Section 6H has the full design,
and "The units-sold reward system (removed in M6.3)" there records what was removed.

---

## Environment boundary (M1–M6 vs M7)

This is the agreed project lifecycle. It is binding for this milestone and for **every**
milestone until M7.

| Phase | Firebase | Data | Payments | Secrets | Deployment |
|---|---|---|---|---|---|
| **M1–M6** (now) | Development/demo project and Firestore emulator only (`.firebaserc` default `demo-swaraj-agrotech` for the emulator; the dev project configured in the local, gitignored `.env.local`) | Emulator seed data and dev/demo data | Mock/test only (`NEXT_PUBLIC_ENABLE_MOCK_PAYMENT`, non-production `NODE_ENV`) | Dev/demo credentials only, kept in gitignored `.env.local` | **None to production.** Dev/demo environments only. |
| **M7** | Client's production Firebase connected | Real client data | Real Razorpay | Production secrets configured | Production audit, readiness review, go-live |

**Rules (apply to every contributor and every AI session):**

1. **Never** request, create, reference or assume production Firebase credentials, production
   service accounts, a production project ID, or production secrets before M7.
2. **Never** deploy the app or `firestore.rules` to a production project before M7.
3. **Never** run the data-audit tool against anything other than the Firestore emulator. The
   dev/demo cloud project may be read only if the owner explicitly asks, and only with
   credentials that already exist for that project. No new service accounts are created for it
   in M1–M6.
4. Any task that seems to need production access is **out of scope**: stop and report it as an
   M7 item.
5. Checkpoints `v0.x.x` produced in M1–M6 are **development/demo checkpoints**. None of them is
   a production release.
6. Checkpoint archives must never contain `.env*`, key files, `node_modules`, `.next`,
   `audit/live/` or archives. Build them with `git archive` from a committed tree.

**Data audit tool.** `scripts/audit/m51a-live-audit.mjs` implements 14 checks (A1–A14) over
users, invites, orders, commissions, listings and settings. In M1–M6 it is **emulator-only by
code**: it refuses to start unless both `--emulator` is passed and `FIRESTORE_EMULATOR_HOST` is
set, it contains no credential path, and its purpose is to prove the detection logic against
seeded data (`npm run audit:emulator`). It is **not** a deployment gate in M1–M6. Auditing real
client data, and the repair rules that follow from it, are M7 tasks.

---

## Security Enforcements
- Admin endpoints verify the Firebase ID token and re-read `users/{uid}` securely inside the API.
- `firestore.rules` ensures:
  - Users only see their own wallets and payouts.
  - `settings/*` (commission, delivery, intro) is readable by any signed-in user and written only
    by the server, so settings that name people (M6.3's `moneySettings/*`) live in a server-only
    collection instead.
  - No client can spoof their `wallet` balance, team counts, ranks or rank rewards - these are
    purely backend-driven. Every M6.3 collection is server-only through the catch-all deny; M6.3
    added no client rule (section 6H).
  - **Since v0.5.1 (section 6I):** a user document can be created only in the same write that
    consumes its invite for that user (`getAfter`); `isAdmin()` and `isSuperadmin()` also require
    the caller's `status == 'active'`, so a suspended admin has no admin powers with the client SDK;
    an address update may change only the editable fields, each checked like create.
  - **Since v0.5.3 (section 6K):** no user document is ever updated from the client SDK
    (`allow update: if false`), so a sponsor changes only through the API; at sign-up the
    profile's email must equal the signed-in account's (case-insensitive), the name is 1–80
    characters and the phone at most 13, and the invite's sponsor must still be an active client.

### Server-side invariants (M5.1a)

**The Firebase Admin SDK bypasses `firestore.rules` entirely.** Every API route writes with
elevated credentials, so any invariant that matters must be enforced in the route itself.
`lib/server-guards.ts` is the single place these live, so the routes cannot drift apart.

| ID | Invariant | Enforced in |
|---|---|---|
| SI-1 | `roles` only ever contains values from `{superadmin, admin, client}`, deduped, at least one. **Amended by SI-28 (M6.4):** only the three role sets. | `sanitizeRoles()`; invite role allowlist; `firestore.rules` users-create |
| SI-2 | `superadmin` can never be granted through the app — no invite, no PATCH. Only the Firebase console. | Invite API (`INVITABLE_ROLES`); rules; users PATCH |
| SI-3 | Only a Superadmin can create `admin` invites. | `POST /api/admin/invites` |
| SI-4 | A sponsor is `null`, or an existing user holding the `client` role who is not the user themselves. **Since v0.5.3 the sponsor must also be active** (`status == "active"`, fail-closed): at sign-up the `users` create rule re-checks the invite's sponsor when the invite is used (it exists, holds `client` and is active), and `assertSponsorAssignable` refuses a sponsor who isn't active with 400 `NOT_ACTIVE`, the code invites use. | Invite API (D2); `assertSponsorAssignable()`; `firestore.rules` users create |
| SI-5 | The sponsor graph is acyclic. No assignment may create a cycle; checked inside a transaction. **Since v0.5.3 a sponsor changes only through `PATCH /api/admin/users/[uid]`** (superadmin): the `users` update rule is `allow update: if false`, so the client SDK can't change a sponsor, or anything else on a user document, without the cycle check. | `assertSponsorAssignable()`; `firestore.rules` users update |
| SI-6 | Commission distribution never pays the same recipient twice for one order, even if stored data is corrupt. | `resolveSponsorChain()` stops at the first repeat |
| SI-7 | Every mutating API — and every privileged admin read — requires `caller.status === "active"`. For mutations the caller's status **and role** are re-read with `t.get` inside the same transaction as the write, as the first read, so a concurrent suspension or demotion cannot slip through. **Since v0.5.3** `POST /api/checkout/init` does this too: `loadCaller`, then one transaction that re-reads the caller as an active **client** (decision 1a) before the address, products and listings and writes the purchase and its orders; and `POST /api/admin/ranks/refresh` re-reads the caller as an active superadmin inside the lease transaction, before the lease is taken. | `loadCaller()` pre-check + `requireActiveCallerInTxn()` |
| SI-8 | Only a Superadmin can approve, reject or complete a payout. Admins may view the queue. | `POST /api/admin/payouts/process` |
| SI-9 | An order is never marked paid without commissions generated from a valid commission config. | `POST /api/checkout/verify` (fails closed, 503) |
| SI-10 | A Superadmin cannot suspend themselves or another Superadmin. `client` cannot be removed from a user who sponsors others. | `PATCH /api/admin/users/[uid]` |
| SI-11 | Only the buyer, an admin, or the system auto-release may mark an order delivered. The seller never can, whatever other role they hold. The actor is derived server-side. (M5.2) **No one confirms or releases an order whose commission they earn** (v0.5.1, owner policy Q11): an admin who is the seller or a recipient of any commission on the order is refused by update-delivery (403 `CALLER_EARNS_COMMISSION`) and skipped by release-due ("caller earns commission"); the buyer's own confirmation is unchanged. **The buyer is the buyer before being an admin** (v0.5.3): the actor is checked seller, then buyer, then admin, so a buyer who also holds an admin role can't mark their own purchase shipped and confirms it as the buyer (`deliveredBy: "buyer"`). | `deriveDeliveryActor` + `validateDeliveryActor` (`lib/order-transitions.ts`); `POST /api/orders/update-delivery`; `POST /api/admin/orders/release-due` |
| SI-12 | Only a superadmin may refund. A refund is allowed only before delivery, while every commission for the order is still pending; it is idempotent per order and moves no wallet, reward or payout document. (M5.2) | `POST /api/admin/orders/refund`; `validateRefund` |
| SI-13 | Catalogue prices are integer paise at rest and in every computation. There is no float rupee `price` field and no float multiplication. (M5.2) **Amended in M6.4:** the prices are `sizes[].pricePaise` (₹0.01–₹1,00,000 each), validated by the product routes; the browser can no longer write products (rules `allow create, update: if false`). | `lib/catalogue/sizes.ts`, `lib/catalogue/product-input.ts`; `POST /api/admin/products`, `PATCH /api/admin/products/[id]`; `productPricePaise` (`lib/catalogue-price.ts`) for legacy data |
| SI-14 | Report endpoints are server-side and role-scoped: an admin never receives a superadmin-only section (403, never omitted silently); a client's report only ever describes the caller, by token uid — no uid parameter is read. (M6.1) | `GET /api/admin/reports` (`isSuperadminSection`); `GET /api/me/reports` |
| SI-18 | An invite created by a client always has role `client`, sponsor = the creator, and counts toward that client's limit of 20 open invites; sign-up through any invite stays the unchanged, rules-checked flow. (M6.1) | `POST /api/me/invites` (`inviteDocument`, `openInvitesQuery`); `firestore.rules` users-create (unchanged) |
| SI-19 | **(amended, plan §2A)** Product and intro **images** are written only by the server (Admin SDK), after a magic-byte check (JPEG, PNG or WebP) and a 2 MB limit. An intro **video** may be written directly by an active superadmin, only through the narrow `intros/videos` create rule, and becomes usable only after the server's byte (MP4 or WebM) and size (≤ 50 MB) check. Every other client Storage access is denied. (M6.2) | `POST /api/admin/images` (`lib/uploads/image-server.ts`); `storage.rules`; `POST /api/admin/intro/video` (`lib/uploads/video-server.ts`) |
| SI-20 | Catalogue statistics expose counts per product id only, never a buyer or seller id or name. (M6.2) | `GET /api/catalogue/stats` (`lib/catalogue/stats-server.ts`) |
| SI-21 | Each delivered order updates the delivery statistics exactly once: a deterministic per-order marker, read in the delivery transaction before anything is written. (M6.3) **Amended in M6.4:** the marker records the order's financial year (`fy`), and the seller's year totals are added with it (SI-31). | `recordDeliveryStats` (`lib/delivery-stats-server.ts`) in `deliverOrderInTxn`; `deliveryStats/order_{orderId}`; the backfill uses the same marker |
| SI-22 | A rank step is unlocked at most once per user, is never revoked, and keeps the snapshot of the step at unlock time. (M6.3) | `rankUnlocks/{uid}_{stepId}` and `rankRewards/{uid}_{stepId}`, created in one transaction only if absent (`lib/ranks/refresh-server.ts`) |
| SI-23 | No rank reward or pool share reaches a wallet without a superadmin approval inside the crediting transaction, and each credit has a deterministic wallet-transaction id (exactly once). (M6.3) | `approveReward` (`lib/ranks/rewards-server.ts`), `approveRun` (`lib/admin-pool/runs-server.ts`), both through `creditWalletEntry` |
| SI-24 | An admin-pool month is approved at most once; every share is equal integer paise, Σ shares ≤ the pool, and the remainder is recorded and never paid. (M6.3) **Amended in M6.4:** monthly runs are read-only (SI-34); the yearly pool's rules are SI-32. | `approveRun` (M6.3, kept for reading); `poolMaths` (`lib/admin-pool/config.ts`, BigInt) |
| SI-25 | Every change to a money setting is logged in the same transaction (who, when, before, after), in a collection no client can read. (M6.3) **Since v0.5.3 this includes `settings/commission` and `settings/delivery`**, logged with `setting: "commission"` or `"delivery"`. | `writeMoneySettings` and (v0.5.3) `writeLoggedSettings` (`lib/money-settings-server.ts`) → `moneySettingsLog` |
| SI-26 | Checkout quantities are whole numbers from 1 to 999 (`Number.isInteger`), checked before any stock or price maths; anything else is 400 "Invalid quantity for {product}" and nothing is written. (v0.5.1) **Amended in M6.4:** quantities are packs. | `POST /api/checkout/init` |
| SI-27 | Only a superadmin can reactivate an account a superadmin suspended. A suspension records `suspendedBy` (the caller's uid) and `suspendedByRole` (`"superadmin"` or `"admin"`); a plain admin may reactivate only a suspension whose `suspendedByRole` is `"admin"` (an older suspension with none needs a superadmin), else 403 `SUPERADMIN_SUSPENSION`. Reactivation removes both fields. (v0.5.3, decision 3a) | `PATCH /api/admin/users/[uid]`; `userActions` (`lib/users/users-view.ts`, display only) |
| SI-28 | A user's `roles` is exactly one of `["client"]`, `["admin","client"]`, `["superadmin"]` at every write: the role PATCH grants only the first two, sign-up writes the invite's set (admin → `["admin","client"]`), and `superadmin` is granted only in the console (SI-2). (M6.4) | `lib/roles.ts`; `PATCH /api/admin/users/[uid]`; `firestore.rules` users create; `scripts/migrate/m64-roles.mjs` for old data |
| SI-29 | Every product has an integer GST rate 0–10000 bp. Each order item keeps its rate; its commission base is `floor(lineTotal × (10000 − gstBp) / 10000)`; the commission pool is computed from the order's base (a pre-M6.4 order without one uses `amountPaise`). (M6.4) **Amended in v0.7.0:** the commission base is the size's **base price** minus the GST percentage, `floor(basePrice × packSize × qty × (10000 − gstBp) / 10000)` per line; the selling price no longer affects commission. A size without a valid base price can't be sold. The base passed to the commission helper is, in order: (1) the order's private record `orderCommissionBases/{orderId}` (from v0.7.0); (2) else the order document's `commissionBasePaise` (M6.4 to v0.6.0, the selling price minus GST); (3) else `amountPaise` (before M6.4). A private record that exists but is invalid is verify's generic refusal, with nothing written. | `lib/gst.ts`, `lib/catalogue/base-prices.ts`; `POST /api/checkout/init`; `POST /api/checkout/verify`; `generatePendingCommissionsForOrders` (`lib/commission-server.ts`) |
| SI-30 | A pack's price is always the catalogue size price × the seller's pack quantity, computed on the server; sellers never set a price. Stock is per seller, product and size, in packs; checkout refuses a pack size that differs from the offer; verify deducts and a refund restores the same offer. (M6.4) | product, offers (`/api/me/listings/[productId]`) and checkout routes; verify; refund |
| SI-31 | Each delivered order adds its `amountPaise` to its seller's year totals for the FY of its delivery exactly once (the SI-21 marker records the FY). A member's chain sales for a year is their own plus every descendant's year total, by the sponsor tree at computation time. (M6.4) | `recordDeliveryStats`; `scripts/migrate/backfill-delivery-stats.mjs`; `sumSubtrees` (`lib/admin-pool/chain-sales.ts`) |
| SI-32 | One yearly pool per completed FY, approved at most once and locked. Band allocations sum to exactly 10000 bp; every share is floored integer paise; Σ paid ≤ the pool; empty bands and every remainder are recorded as kept by the company; credits use `wallet_txn_adminpool_{fy}_{uid}`; approval is refused if the settings, the chain-sales inputs or the candidates changed since the preview. (M6.4) | `lib/admin-pool/years-server.ts`; `yearPoolMaths` (`lib/admin-pool/config.ts`) |
| SI-33 | Leaderboards expose only first name and last initial, position, active-member counts (client boards) and whole progress percentages (Special admin boards) — never a uid, email, phone or rupee amount; suspended members are left out; a member's own figures are only about themselves. (M6.4) | `lib/ranks/leaderboard.ts`, `lib/ranks/leaderboard-server.ts`; `GET /api/me/leaderboards/ranks`, `GET /api/me/leaderboards/special-admins` |
| SI-34 | Monthly pool runs are read-only from M6.4: no save, preview, approve or discard (410 `MONTHLY_POOL_RETIRED`). (M6.4) | `app/api/admin/admin-pool/runs/[month]/route.ts`; `lib/admin-pool/runs-server.ts` |
| SI-35 | Base prices are private. They are stored only in the server-only `productCosts/{productId}` (set by an active superadmin through the product routes, re-checked in the transaction; an admin's base is 403) and the server-only `orderCommissionBases/{orderId}` (written by checkout with the order). Only `GET /api/admin/products/[id]/base-prices` returns them, to an active superadmin only, `private, no-store`. No order, order item, commission record, product, listing, cart or API response a buyer, seller or admin can get carries a base price or a commission base; a product size carries only `ready` (it has a valid base price), written by the product routes. A base price is whole paise, ₹0.01–₹1,00,000, never above its size's selling price. **Known limit (accepted by the owner, 2026-10-28):** a commission recipient can estimate the base price from the pool amount on their commission record, the overall percentage and the order's GST rate; no stored field reveals it. (v0.7.0) | `lib/catalogue/base-prices.ts`; `POST /api/admin/products`, `PATCH /api/admin/products/[id]`, `GET /api/admin/products/[id]/base-prices`; `POST /api/checkout/init`; `firestore.rules` catch-all (unchanged) |
| SI-36 | Crop Scanner isolation & on-device privacy: leaf photos never leave the client device (no Storage writes, no base64 payloads to Firestore, zero server-side image processing). Only superadmin-mapped, active catalogue products are recommended in diagnosis responses (`GET /api/scanner/conditions/[classId]`); no base price or cost information ever reaches scanner responses (SI-35). Scanner configuration changes (`enabled`, `minConfidenceBp`) are superadmin-only and write an audit record to `moneySettingsLog` (SI-25). Predictions below the confidence threshold or classified as `unknown` strictly yield the uncertain advisory state. (v0.8.0) | `lib/scanner/infer.ts`; `lib/scanner/settings-server.ts`; `app/api/scanner/**`; `app/api/admin/scanner/**` |

SI-15 … SI-17 stay reserved for the v1.1 work that moved out of M6 (WhatsApp consent, provider
secrets, the crop scanner); see `audit/M6_PLAN.md` §5.4.

**Sponsor assignment (D2):** the inviter becomes the sponsor only when the inviter holds the
`client` role. Plain admins and superadmins issue sponsor-less invites (`sponsorId: null`,
`sponsorName: "Swaraj Agrotech"`), and `admin`-role invites are always sponsor-less. A sponsor
must stay client-capable, which is why removing `client` from a user with a downline is refused.

**Suspension (D3):** a suspended user can still sign in and read their own data, but every
mutating and money action is refused server-side and `AppShell` shows a suspended-account
screen. Status is **fail-closed**: only the exact value `"active"` passes, so a missing or
unknown status blocks the action.

> **M7 caveat.** Blocking `checkout/verify` for suspended users is correct while payment is
> mocked. Once real Razorpay is connected, a *captured* payment must never be left without an
> order: the M7 webhook must either complete the order or refund it, whatever the buyer's status.

---

## 6. Sponsor Relationships

Every client has a sponsor. 
- Admins and Clients **cannot** change sponsor relationships.
- **Only Superadmins** can modify sponsor relationships, through `PATCH /api/admin/users/[uid]`
  only (v0.5.3, SI-5): the rules deny every client-SDK update of a user document.

---

## 6A. Role workspaces and navigation (M5.1b)

**A workspace is a job, not a permission list.** Every authenticated page lives in the
URL-invisible route group `app/(workspace)/`, which mounts the shell and the workspace context
once. A page therefore cannot be shipped without them — the class of bug where a new screen
quietly had no guard (I-07/I-08).

| Workspace | Home | Groups |
|---|---|---|
| **Client** | `/` | Shop (`/products`, `/cart`, `/orders`) · Sell (`/store`, `/store/orders`) · Earnings (`/wallet`, `/store/commissions`, `/store/rank` "Rank" — M6.3, `/store/reports`, `/store/invites`) · Account (`/settings`). `/store/catalogue` (M6.2) has no item of its own: it is reached from `/store` → Add listing, and keeps "My store" highlighted through `NavItem.activeFor` |
| **Admin** | `/admin` | Operations (`/admin/orders`, `/admin/payouts`) · Catalog (`/admin/products`) · People (`/admin/users`, `/admin/invites`) · Account (`/settings`) |
| **Superadmin** | `/admin` | The Admin groups, with Operations adding **Rank rewards** (`/admin/rank-rewards`) and **Admin pool** (`/admin/admin-pool`, title "Special admin pool") — M6.3, plus Configuration (`/admin/commission`, `/admin/settings/ranks` "Ranks" — M6.3, `/admin/settings/intro` — M6.2) |

Superadmin is not a separate URL tree (decision Q2): it is the Admin tree plus one group only it
can see. No existing route path changed in M5.1b. M6.3 replaced `/store/rewards` with `/store/rank`
and `/admin/settings/rewards` with `/admin/settings/ranks`; the old paths no longer exist (404).

**Landing.** Login still redirects to `/`, which is a *shared* route: it renders the client home,
or forwards to `/admin` when the active workspace is Admin. A plain `admin` or `superadmin` user
has no Client workspace and lands on `/admin` (decision Q1). Users holding both roles get an
explicit two-option switch in the rail and the mobile "More" sheet; the choice is kept in
`sessionStorage` under `swaraj-workspace:{uid}`, so it is per tab and needs no server state.

**Guards are UX only.** `lib/workspaces.ts` (pure, unit-tested) is the single source for the rail,
the mobile tabs and the route policy, and `RoleGate` renders a skeleton until the profile is
known so protected UI is never flashed. **None of this is authorization.** Every API keeps its own
server-side checks (SI-1 … SI-13), which remain the only thing that decides what a caller may
actually do. M5.1b added, removed and relaxed nothing server-side for this.

## 6B. Settings and bank details (M5.1b)

`/settings` is open to any signed-in user and has four sections: Profile (`#profile`), Bank
details (`#bank`, client-capable users only), Appearance (`#appearance`) and Account
(`#account`).

**Profile.** Name only (decision Q6). The email is the Firebase Auth sign-in identity and the phone
is the number given at sign-up (stored on the profile, not used to sign in; M6.2 WhatsApp will use
it); both are read-only here. `PATCH /api/me/profile` writes
nothing but `name` and `updatedAt`; anything else in the body is ignored rather than written, so
a crafted request cannot smuggle a role change through a self-service endpoint.

**Bank details.** The governing rule is decision **Q5: the full account number never leaves the
server.** It is stored, it is used to derive `last4`, and that is all.

- `bankAccounts/{uid}` is server-only. The rules block is `allow read, write: if false` — the
  owner cannot read their own document with the client SDK. A leak would need an API bug, not
  just a rules mistake.
- `GET /api/me/bank-details` returns the masked view `{ holderName, last4, ifsc, bankName,
  updatedAt }` or `null`. `PUT` takes `{ holderName, accountNumber, confirmAccountNumber, ifsc,
  bankName? }`, validates all of it server-side — including `confirmAccountNumber === accountNumber`
  (400 `ACCOUNT_NUMBER_MISMATCH`) — and never stores or returns the confirmation. The caller is
  re-read as the first `t.get` in the transaction, before the single write (SI-7).
- The UI shows `•• 4417` everywhere, for the owner, admins and superadmins alike. "Change"
  re-opens the form empty, because there is nothing to pre-fill it with.
- A controlled "reveal for payout" flow belongs with the real payout provider in M7.

**Payouts (decision Q4).** `POST /api/payouts/request` requires a bank account on file — no
document means `409 BANK_DETAILS_REQUIRED` and no writes — and each payout stores a masked
`bankSnapshot` of `{ holderName, ifsc, last4 }` taken at request time, so a later bank change
cannot rewrite the destination of a payout already in flight. The read order inside the
transaction is caller → idempotency → bank → wallet, and every read precedes every write. Payout
IDs, the state machine and the wallet arithmetic are unchanged. There is no cooling-off period
after a bank change; that is recommended for M7.

**Composite indexes.** `firestore.indexes.json` (referenced from `firebase.json`) declares **25**
composite indexes and no field overrides:

| # | Collection | Fields | For |
|---|---|---|---|
| 1 | `walletTransactions` | `userId` ASC, `createdAt` DESC | wallet ledger |
| 2 | `payouts` | `userId` ASC, `createdAt` DESC | wallet payout list |
| 3 | `commissions` | `recipientId` ASC, `status` ASC | home pending commission |
| 4 | `products` | `active` ASC, `createdAt` DESC | the catalogue |
| 5 | `users` | `roles` ARRAY_CONTAINS, `status` ASC | overview active clients |
| 6 | `payouts` | `status` ASC, `amountPaise` ASC | overview `sum(amountPaise)` |
| 7 | `orders` | `status` ASC, `deliveryStatus` ASC | overview awaiting dispatch / in transit |
| 8 | `invites` | `status` ASC, `role` ASC | overview pending client invites |
| 9 | `orders` | `status` ASC, `createdAt` DESC | `GET /api/admin/orders` filtered by status; admin reports (D14) |
| 10 | `orders` | `deliveryStatus` ASC, `createdAt` DESC | `GET /api/admin/orders` filtered by delivery status |
| 11 | `orders` | `status` ASC, `deliveryStatus` ASC, `createdAt` DESC | `GET /api/admin/orders` ("awaiting dispatch") |
| 12 | `orders` | `status` ASC, `deliveryStatus` ASC, `shippedAt` ASC | release-due (M5.2) |
| 13 | `orders` | `sellerId` ASC, `status` ASC, `createdAt` DESC | client reports: my sales, team sales (M6.1 B5) |
| 14 | `orders` | `buyerId` ASC, `status` ASC, `createdAt` DESC | client reports: my purchases (M6.1 B5) |
| 15 | `commissions` | `recipientId` ASC, `createdAt` DESC | client reports: earnings (M6.1 B5) |
| 16 | `payouts` | `status` ASC, `createdAt` DESC | payouts status tabs, paged (M6.1 B6) |
| 17 | `orders` | `status` ASC, `deliveryStatus` ASC, `updatedAt` ASC | release-due fallback, paged (M6.1 B6) |
| 18 | `orders` | `sellerId` ASC, `status` ASC, `createdAt` ASC | client `dataStartDate`: oldest sale (M6.1 B6) |
| 19 | `commissions` | `recipientId` ASC, `createdAt` ASC | client `dataStartDate`: oldest commission (M6.1 B6) |
| 20 | `invites` | `createdBy` ASC, `status` ASC, `expiresAt` ASC | client invites count, B6c (unused since D66, kept) |
| 21 | `invites` | `createdBy` ASC, `expiresAt` DESC | client invites list, B6c (unused since D66, kept) |
| 22 | `invites` | `createdBy` ASC, `sponsorId` ASC, `status` ASC, `expiresAt` ASC | client invites: open count (M6.1 B7a, D66) |
| 23 | `invites` | `createdBy` ASC, `sponsorId` ASC, `expiresAt` DESC | client invites: list, newest first (M6.1 B7a, D66) |
| 24 | `rankRewards` | `status` ASC, `unlockedAt` DESC | the rank-reward queue, a status tab (M6.3 D3) |
| 25 | `rankRewards` | `status` ASC, `snapshot.reward.type` ASC, `unlockedAt` DESC | the rank-reward queue, a status tab filtered by Money or Gift (M6.3 D3) |

Indexes 20 and 21 served the B6c queries before the D66 fix scoped them to `sponsorId == uid`.
They stay declared (index changes are additions only, and removing them would make the next deploy
offer to delete live indexes); retiring them is a tidy-up for later.

The admin reports, Users browse and search, the downline count and the Invites list use these
composites or Firestore's automatic single-field indexes. Every other M6.3 query (the rank filter
on `teamStats`, the ranks report sections, the change logs, the Special admin list) uses an
automatic single-field index; the queue's "All" tab takes no type filter (400
`TYPE_NEEDS_STATUS`), so no third `rankRewards` index is needed.
`tests/m51b.indexes.test.ts` keeps this list and the queries in step.

The emulator ignores indexes entirely. Deploying them to the dev/demo project is an explicit owner
step; **never to production before M7.**

```
npx firebase-tools@15.31.0 deploy --only firestore:indexes --project swaraj-agrotech
```

The tool version is pinned wherever it is invoked, including `npm run test:rules`. If the deploy
offers to delete an index, **read the prompt** rather than answering by reflex: it means the live
project and this file disagree. See `docs/PROJECT_STATUS.md` → "Deploying Firestore indexes".

---

## 6C. API behaviours added in M5.1c

| Route | Behaviour |
|---|---|
| `POST /api/checkout/init` | Refuses a cart containing any item whose `sellerId` equals the caller (P1). Returns **`400 SELF_PURCHASE`** — *"You can't buy your own listing."* — **before any Firestore read or write** (`app/api/checkout/init/route.ts:90`). One self-item refuses the whole cart. `/products/[id]` also stops offering the viewer their own listing, and `/cart` says so inline and disables checkout. `checkout/verify` is unchanged, so a pending self-purchase created on dev before this rule can still be verified. |
| `POST /api/payouts/request` | An `idempotencyKey`, when present, must be a string matching `^[A-Za-z0-9_-]{1,128}$`, or the route returns **`400 INVALID_IDEMPOTENCY_KEY`** without starting a transaction (`:33`). Inside the transaction, if the existing payout belongs to another user it returns **`409 IDEMPOTENCY_KEY_CONFLICT`** with no writes (`:57`, `:147`). An absent key keeps the old behaviour: a generated ID and no idempotency. The `req_{key}` ID format, the read order (caller → idempotency → bank → wallet), the state machine and the success shapes are all unchanged. Closes I-10. |
| `GET /api/admin/users` | Each row now carries **`uid`, taken from the document ID** (`app/api/admin/users/route.ts:93`), placed after the spread so the document ID wins over any stored `uid`. A user document written without the field is still actionable. The response still contains no bank data. |

**Dialogs (`components/ui/Modal.tsx`).** `Modal` takes an optional **`dismissible`** prop, default
`true`. When false, Escape and a backdrop click do nothing, the focus trap stays active, and
`aria-busy` is set on the dialog (`:43`, `:58`, `:73`, `:84`, `:92`). Every dialog whose primary
action is a network mutation passes `dismissible={!submitting}`. This was a money risk, not only a
UX one: dismissing the withdrawal dialog mid-submit used to drop the idempotency key, so a request
that had succeeded but lost its response could be retried under a **new** key and create a second
payout.

---

## 6D. Client-side data flow: the cart

`/cart` keeps its rows in step with `CartProvider` without refetching. `lib/cart-view.ts` holds the
logic as pure functions — no React, no Firebase, no imports — so it is unit-tested directly
(`tests/m51c.cart-view.test.ts`):

- `detailKey(item)` is `{productId}_{sellerId}`, which is also the `productListings` document ID.
- `missingDetailKeys(items, cache)` returns only the keys the detail cache lacks, de-duplicated. A
  quantity change touches no new key, so **nothing is read at all** and the row re-renders straight
  from `cart.items`.
- `buildRows(items, cache)` joins cached product and listing details onto each cart item. Quantity
  and the snapshot price always come from the cart item, never the cache.
- `createRunGuard()` hands each fetch a run id and accepts a result only while it is still the
  latest, so a slow earlier read can never overwrite newer data.

The full-page loading state appears only on the first load. Afterwards a write marks **one** row
pending — `aria-busy`, dimmed, its own buttons disabled — while every other row stays interactive.
`CartProvider`, prices, the self-purchase guard, the invalid-item checks and checkout are unchanged.

## 6E. API behaviours added or changed in M5.2

| Route | Behaviour |
|---|---|
| `POST /api/orders/update-delivery` | The actor is derived server-side (section 4.4). The seller may mark shipped but never delivered (403), even with an admin role; the buyer confirms delivered; an admin may do either unless they are the seller. Writes `shippedAt`, `deliveredAt`, `deliveredBy`, `deliveredByUid`. |
| `GET`/`POST /api/admin/orders/release-due` | **New.** Admin or superadmin. GET counts due orders and writes nothing; POST releases up to 200, one transaction each (section 4.4). |
| `GET`/`POST /api/admin/delivery-config` | **New.** Superadmin only. `settings/delivery.autoConfirmDays`, a whole number 0–30 (1–30 since v0.5.1), default 7. |
| `POST /api/admin/orders/refund` | **New.** Superadmin only; mock refund before delivery (section 4.3). |
| `POST /api/admin/commission-config` | Every percentage must be a whole number: `400 NON_INTEGER_PERCENTAGE`, before any transaction (I-39). |
| `POST /api/checkout/init` | Reads the price only through `productPricePaise`; a product with no valid `pricePaise` → `400 Product … has no valid price`, before any write. |
| `POST /api/orders/cancel` | Behaviour unchanged (unpaid orders only); its unreachable paid-order stock branch was removed. |
| `POST /api/orders/recover-commissions` | **Removed** (I-25). It had no caller, predated the order lifecycle, and duplicated update-delivery's crediting path; SI-9 already makes a paid order without commissions impossible. |

---

## 6F. Reports, lists and client invites (M6.1)

Plan: `audit/M6_PLAN.md` §2 and §5.1 (R1–R8). Record: `audit/M6.1_PROGRESS.md`.

### Reports

**Endpoints — one section per request.** Each section succeeds or fails on its own, and the pages
request their sections in parallel.

| Endpoint | Who | Sections |
|---|---|---|
| `GET /api/admin/reports?section=&from=&to=&g=` | admin and superadmin | `summary`, `sales`, `fulfilment`, `products`, `sellers`, `network`; **superadmin only:** `commissions`, `payouts`, `ranks` |
| `GET /api/me/reports?section=&from=&to=&g=` | any active client, about themselves only | `summary`, `earnings`, `team`, `selling`, `wallet`, `buying`, `ranks` |

M6.3 replaced each `rewards` section with `ranks` (`rewards` is now 400 `INVALID_SECTION`):
- **Admin `ranks`:** rank rewards unlocked in the period (by `unlockedAt`), decided in the period
  (by `decidedAt`: money credited in paise, gifts handed over, not approved), what waits now, and
  each rank in step order (a rank no longer configured is named from its snapshot).
- **Member `ranks`:** their active members, rank and next step under the current steps, and the
  rewards they unlocked in the period with their status. The member team report adds "Your rank
  counts every level; this report shows the first four."
- **`wallet`:** five types (section 5).

**Role scoping (SI-14):**
- An admin asking for a superadmin-only section gets **403**: it is never silently omitted.
- An unknown section is **400 `INVALID_SECTION`**.
- The client endpoint reads only the verified token's uid. No uid parameter exists.

**Metric definitions.** All are by **order date** (`order.createdAt`, Q3a). Orders carry no
payment timestamp; with Razorpay the gap is minutes.

| Metric | Definition |
|---|---|
| Gross sales | Σ `amountPaise` of orders with `status ∈ {paid, refunded}` |
| Refunds | Σ `amountPaise` of `refunded` orders, **counted in the period the order was placed** (Q10a), so Net = Gross − Refunds holds for every period |
| Net sales | Gross − Refunds (= Σ of `paid` orders) |
| Delivered sales | Net sales where `deliveryStatus = delivered` (the commission-earning part) |
| Orders | count of `paid` + `refunded`; pending, failed and cancelled are excluded |
| Average order value | Net sales ÷ count of `paid` |
| Units | Σ `items[].qty` of `paid` orders |
| Commission | Σ `commissions.amountPaise` by `createdAt`, by status (pending / available / reversed) and by position (seller, L1…L4) |
| Payouts | Σ `payouts.amountPaise` by `createdAt`, by status |
| New clients | users whose `roles` contain `client`, by `createdAt` |
| Rank rewards (M6.3) | `rankRewards` by `unlockedAt` (unlocked) and `decidedAt` (credited, handed over, not approved), per rank; money in paise from the step snapshot |

**Time and limits.**
- **Dates and buckets:** dates are calendar days in **IST** (Asia/Kolkata). Day, week (Monday
  start) and month buckets are computed in IST and clipped to the range.
- **Range:** at most **366 days**, and never in the future. Granularity defaults to day (≤ 31
  days), week (≤ 120) or month, and can be overridden.
- **Document cap:** each section counts its documents first. More than **20,000** → **422
  `RANGE_TOO_LARGE`** ("choose a shorter range"), and nothing is read. A client's downline is
  capped at 5,000 members over 4 levels (**422 `TEAM_TOO_LARGE`**).
- **Money:** integer paise throughout.
- **Rollups:** none; they are an M7 item if data grows.

**Comparisons.**
- `summary` compares the period with the previous one of the same length, immediately before it.
- It also returns **`dataStartDate`**: the IST date of the oldest order (admin), or of the
  caller's oldest sale or commission (client).
- A previous period that ends before `dataStartDate` shows "no earlier data", never a misleading
  percentage. Other wordings: "▲ up from ₹0 in <dates>" and "▼ down to ₹0 vs <dates>".

**Errors are never zeros.**
- A failed query is a **500** with a message, plus `needsIndex: true` when Firestore names a
  missing index.
- Bad data is a 500.
- The page shows `ErrorState` with Retry for that section only, distinct from the empty state ("No
  orders in this period").

**CSV and print.**
- Each table has **Export CSV**: UTF-8 with a BOM (Excel opens it correctly) and CRLF lines.
- Money appears as two columns, rupees with 2 decimals and raw paise.
- Text cells are guarded against spreadsheet formulas.
- File names look like `swaraj-<report>-<from>_<to>.csv`.
- **Print** shows every section with its chart and its table, in light or dark theme.

**Team privacy (client `team`).**
- Members are counted per level, L1…L4 (following `sponsorId`), with counts and totals only:
  never names, never orders.
- A level with **fewer than 3 members** returns its member count with `teamSalesPaise: null` and
  `hidden: "too_few_members"`. The server never sends that number.
- The page and the CSV show "Hidden: fewer than 3 members". The team sales total covers **visible
  levels only**.

### Lists (I-42)

**The pagination contract.**
- Admin Orders, Invites, Payouts and Users take `limit` (default 25, max 100; otherwise **400
  `INVALID_LIMIT`**) and `cursor` (the id of the previous page's last document, checked on the
  server; unknown or malformed → **400 `INVALID_CURSOR`**).
- Each response keeps its existing key (`orders`, `invites`, `payouts`, `users`) and adds
  `nextCursor` (`null` on the last page).
- Pages show "Load more", and reload page 1 after any action.
- **No filter or search ever runs on a loaded page only.**

**Each list.**
- **Orders:** `createdAt` desc with the existing `status` / `deliveryStatus` filters.
- **Invites:** document-id order. An admin's scope is in the query (`role in ["client", null]`);
  invites stored with an explicit `role: null` are not returned to plain admins (D49, an M7 data
  fix).
- **Payouts:** `?status=requested|approved|completed|rejected` filters on the server (none or
  `all` = every payout). The response adds **`counts`** `{ all, requested, approved, completed,
  rejected }` from `count()`, shown on the tabs.
- **Users:** document-id order. An admin's scope (clients who are not admins or superadmins) is
  applied **while reading**, in batches of 100, at most 500 documents per request. Each row carries
  `sponsorName`.

**Users search.** `GET /api/admin/users/search?q=&role=&exclude=` (admin or superadmin):
- `q` needs 2+ characters. It matches a case-insensitive substring of the name or email, or an
  exact uid, over **all** users in the caller's scope, at most 50 results plus `more`.
- Above **10,000 users** it refuses with **422 `SEARCH_TOO_BROAD`** before scanning.
- The sponsor picker uses it with `role=client` and `exclude=<the user>`.

**Downline count.** `GET /api/admin/users/[uid]/downline-count` (superadmin) returns `count()`
of `sponsorId == uid`. The roles dialog shows it before Client is removed; the PATCH guard (SI-10)
still decides.

**Release-due fallback paging:** see section 4.4. The response contract and the delivery path are
unchanged.

### Client invites (R8, SI-18)

| Endpoint | Behaviour |
|---|---|
| `POST /api/me/invites` | An active client. One transaction: the caller is read first (SI-7), then their open invites are counted, then the invite is written. The request body is never read. The invite is always role `client` with the caller as sponsor, in exactly the admin client-invite shape (`inviteDocument`). At **20 open invites** (pending and not expired) → **409 `INVITE_LIMIT`** `{ limit, openCount }` |
| `GET /api/me/invites` | The caller's own invites, newest first (`expiresAt` desc), paged as above. Each row is `{ token, status: pending\|consumed\|expired, expiresAt, consumedAt, path, joinedName, joinedMoved }`; the response adds `openCount` and `limit`. **Who joined: the name only, while they're still in your team** (below; since v0.5.2) |
| `DELETE /api/me/invites/[token]` | Revokes the caller's own pending invite (deletes it, so the link stops working). Someone else's → 403; consumed or expired → 409; unknown → 404 |

- **"Own" (D66)** means `createdBy == uid` **and** `sponsorId == uid`. Invites an admin + client
  account made for another sponsor appear only on `/admin/invites` and don't count toward its 20.
- **The limit under simultaneous requests:** the count is read inside the create transaction, but
  Firestore does not document that this blocks a simultaneous matching insert. So the limit **can
  be exceeded only by simultaneous requests** from the same client, never by requests made one after
  another. (The emulator held it in testing; that is not proof for production.)
- **Admin sponsor choice (option C):** `POST /api/admin/invites` takes an optional `sponsorId`
  for a **client** invite.
  - It is read in the transaction after the caller, and must exist, hold the client role and be
    active; otherwise **400 `INVALID_SPONSOR`** with a `reason`.
  - Without it, the D2 rule above is unchanged.
  - Admin-role invites never have a sponsor.
- **Sign-up is unchanged:** `app/invite/[token]` and the `users` create rule in
  `firestore.rules` already accept a client-made invite. An end-to-end emulator test proves the
  new user's sponsor is the inviting client. (Since v0.5.1 the rule also requires the same write to
  consume the invite; section 6I. Since v0.5.3 it also binds the email to the signed-in account,
  limits the name and phone, and re-checks that the sponsor is an active client; section 6K.)
- **UI:** `/store/invites` ("Invite members", in the Earnings group) creates, copies, shares
  (`navigator.share` where the browser offers it) and revokes. `/admin/invites` has a Sponsor
  field for client invites.
- **Who joined (amended by the owner 2026-10-21, v0.5.2; the M6.1 decision "never who joined" is
  changed).** A consumed row names the member who joined through it, **name only, while they're
  still in your team** (their `sponsorId` is the caller): `joinedName` is their trimmed name, or
  `null` when it's empty. Once a superadmin moves them to another sponsor, `joinedName` is `null`
  and `joinedMoved` is `true` ("Moved to another team"); a deleted member gives `null` and `false`
  ("A new member"). Pending and expired rows, and the POST response's new row, are `null` and
  `false`. The route reads the members named by the page's consumed invites in **one `getAll` per
  page**, never row by row. A row **never** carries `consumedBy`, nor the member's uid, email or
  phone. **Team reports stay counts only** (the team privacy rules above are unchanged).

## 6G. Uploads, the catalogue and the intro (M6.2)

Plan: `audit/M6.2_PLAN.md` (Rev 6; the video intro is §2A). Record: `audit/M6.2_PROGRESS.md`. UX:
`audit/M6.2_UX.md`. Changelog: `audit/M6.2_CHANGELOG.md`.

### Uploads and Storage

**The switch.** `NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED`, read through `imageUploadEnabled()`
(`lib/uploads/flags.ts`), is on only for the exact value `"true"`, and is baked into client bundles
at build time. **`v0.4.1` ships with it unset**: Storage needs a Blaze project and dev is on Spark.
With it off:
- the product form and the intro editor render paste-a-link fields only, with no upload control;
- `POST /api/admin/images` and `POST /api/admin/intro/video` return **503 `upload_not_enabled`**
  before reading anything, and `DELETE /api/admin/images` is a 204 no-op.

Switching it on is an owner step (PROJECT_STATUS → "Deferred owner steps (C3)").

**Images (product photos and the intro cover).**
- **In the browser** (`lib/uploads/image-client.ts`):
  - JPEG, PNG or WebP up to 20 MB; HEIC gets its own message.
  - The image is decoded with its EXIF orientation and resized to at most 1200 px on the long side.
  - It is re-encoded as WebP at quality 0.85, or as JPEG on a white background where the browser
    can't encode WebP, with one retry at 0.7 if it is still over 2 MB.
  - The upload goes by `XMLHttpRequest`, for progress.
- **`POST /api/admin/images?kind=product|intro`** (multipart, one `file` field):
  - `product` needs admin or superadmin; `intro` needs superadmin.
  - The body is read with a cap of 2 MB + 64 KB, whatever `Content-Length` says.
  - The file is checked by its **magic bytes** (JPEG `FF D8 FF`, the PNG signature, WebP
    `RIFF`…`WEBP`): anything else is 400 `bad_image_type`, and over 2 MB is 413 `image_too_large`.
  - It is written with the Admin SDK (`lib/uploads/image-server.ts`) to
    `{kind}s/{yyyy-mm UTC}/{uuid}.{ext}`, with the extension taken from the detected type and never
    from the file name.
  - Each object gets `contentType`, `cacheControl: public, max-age=31536000, immutable` and a
    `firebaseStorageDownloadTokens` UUID.
  - The response is 201 `{ url }`, the **download-token URL**
    `…/v0/b/{bucket}/o/{path}?alt=media&token=…`, built by `downloadUrl()`. firebase-admin's
    `getDownloadURL` isn't used, because the emulator refuses it under deny-all rules.
  - The bucket comes from `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` (`bucket()` in
    `lib/firebase-admin.ts`). If it is missing, the response is 500 `storage_not_configured`.
- **What the product stores:** the URL goes in the existing `imageUrl` field, so there is no schema
  or rules change, and pasted links keep working everywhere.
- **Delete after save:**
  - Only after a product is saved does the form send the replaced URL (`cleanupAfterSave`) to
    `DELETE /api/admin/images { url }`.
  - The server deletes it only if it is in our bucket under `products/`, has a name `storeImage`
    could have written, and no product's `imageUrl` still equals it (otherwise 409 `image_in_use`).
    A file that is already gone counts as deleted.
  - Cancel never deletes. Uploads that are never saved are left for the M7 clean-up script.

**Intro videos (plan §2A).** A video is too large to pass through an app route, so:
1. The superadmin's browser uploads it with the client SDK (`storage` from `lib/firebase.ts`,
   imported only), resumably, with progress and Cancel, to `intros/videos/{uuid}.{mp4|webm}`.
2. `storage.rules` allows exactly that create (below).
3. `POST /api/admin/intro/video { path }` (superadmin; 503 with the switch off) registers it
   (`lib/uploads/video-server.ts`):
   - the path must be `intros/videos/{uuid}.{mp4|webm}` (otherwise 400 `invalid_path`), and the
     object must exist (otherwise 404);
   - the bytes must be MP4 (`ftyp` at offset 4) or WebM (`1A 45 DF A3`): otherwise the object is
     deleted and the response is 400 `bad_video_type`;
   - the size must be ≤ 50 MB: otherwise the object is deleted and the response is 413
     `video_too_large`;
   - then it sets the content type, the cache lifetime and a download token, and returns 200
     `{ url }`.

   Re-registering issues a new token, which invalidates the old URL; reusing the token is an M7
   item.

**`storage.rules`.** Deny-all (`match /{allPaths=**} { allow read, write: if false; }`) plus one
rule. `match /intros/videos/{name}` allows **create** only when all of these hold:
- the caller is signed in;
- **`resource == null`**: nothing is there yet, so no overwrite. The emulator evaluates a write onto
  an existing object as a create, and this check comes before the lookup.
- the caller's `users/{uid}`, read by cross-service `firestore.get`, holds `superadmin` with
  `status == 'active'`;
- the name is `{uuid}.mp4` or `{uuid}.webm`;
- the content type is `video/mp4` or `video/webm`;
- the size is ≤ 50 MB.

No client may read, update or delete anywhere; files are served through their download-token URLs.
`storage.rules` is deployed only when uploads are switched on (C3).

**The Storage emulator and `npm test`.** `firebase.json` declares `storage.rules` and the Storage
emulator on port 9199. `npm test` (`test:rules`) runs `emulators:exec --only firestore,storage`
with **two Vitest passes**: everything except `tests/storage.rules.xservice.test.ts`, then that
file alone. The reasons:
- The Storage emulator resolves `firestore.get` only in the emulator's own project,
  `demo-swaraj-agrotech` (the `.firebaserc` default), whatever project a test names.
- In the first pass, `firestore.rules.test.ts` (which clears that project before every case) and
  `m51b.fixtures.test.ts` (which seeds and audits it, asserting exact user lists) run in parallel
  against that same project.
- So the cross-service file seeds `m62xs-*` users there only in the second pass, and deletes them,
  and its objects, in `afterAll`.

### The catalogue (CR-2)

- **`/store/catalogue`** (client) is reached from `/store` → Add listing. `/store`'s old add dialog
  is gone; its Set Qty dialog is unchanged.
  - **Recommendation rows:**
    - Best sellers: units sold in 30 days.
    - Most reordered: repeat buyers in 90 days.
    - New arrivals: products created in the last 30 days.
    - Each row holds up to 10 products and shows **only when 3 or more qualify**, and only in the
      default view: no search, category or "Not listed yet", **and the page's default sort**
      (`v0.4.2`). Any other sort hides the rows, so the re-ordered grid sits right under the
      toolbar.
    - When the chosen stats sort has nothing to rank (every product in the grid has 0), a note
      under "All products" says they are in name order (`allTiesNote`, `v0.4.2`).
  - **The grid:** search over name and category; category chips (grouped trimmed and
    case-insensitively); five sorts with a name tie-break; and "Not listed yet".
  - **Badges** are outline badges with a coloured icon. They show only with their row, at most two,
    and never a row's own badge on that row's cards.
  - The pure rules are in `lib/catalogue/view.ts`.
- **Data:**
  - Active products: `where active == true orderBy createdAt desc limit 501`, index #4. The page
    shows the newest 500 and a notice beyond that.
  - The caller's listings: a live listener on `productListings where sellerId == uid`.
  - The stats: below.
  - The grid renders once the stats have settled (success, failure, or 5 s), and the default sort
    is fixed at that moment: Best selling with stats, Newest without. So the order never jumps.
- **Adding:** "Add to my store" opens the quantity dialog, then one `setDoc` creates
  `productListings/{productId}_{uid}` **with** the chosen `availableQty` (`createListing` in
  `lib/listings-client.ts`: the old `/store` fields plus the quantity; the existing create rule
  already accepts any whole quantity ≥ 0). "Edit quantity" is the existing update.
- **`GET /api/catalogue/stats`** (active client; anyone else gets 403) returns
  `{ computedAt, products: { [productId]: { unitsSold30d, repeatBuyers90d } } }`: **counts per
  product id only** (SI-20), with `Cache-Control: private, no-store`.
  - It reads 90 days of orders with M6.1's own query, `ordersQuery(…, SALE_STATUSES)` through
    `readCapped` (index #9 `orders (status ASC, createdAt DESC)`; `DOC_CAP` 20,000, over which it is
    422 `RANGE_TOO_LARGE`).
  - It uses its own field list and buyer mapping (`lib/catalogue/stats-server.ts`); M6.1's
    `OrderRow`, `toOrderRow` and `SALE_FIELDS` are unchanged.
  - **Paid orders only:** refunded orders are read by the shared query but not counted.
  - **Units:** the sum of item quantities in orders placed at or after now − 30 days.
  - **Repeat buyers:** buyers who bought the product in **2 or more distinct `purchaseId`s** at or
    after now − 90 days, so one checkout that bought it from two sellers counts once.
  - The windows roll back from the request time, in milliseconds, with both edges included.
  - A corrupt order in the window is a 500 `REPORT_DATA_INVALID`; failures are never zeros (I-30).
- **The cache:** `catalogueStats/current` `{ computedAt, products }` holds non-zero products only.
  It is reused while under 6 hours old, then recomputed and overwritten (concurrent recomputes are
  harmless: the last write wins). It is server-only (the rules' catch-all).

### The intro (CR-3, plan §2A)

- **One screen:** a video (optional), a title, optional text and a button.
  - On phones it is a full-screen sheet; on desktop, a centred dialog up to 640 px wide.
  - Focus starts on the title and the rest of the page is inert; Escape counts as Skip, and a
    backdrop click does nothing.
  - The video is `autoplay muted playsinline controls preload="metadata"`, with the cover as its
    poster and a "Tap for sound" button. It doesn't autoplay with **reduced motion** or **Data
    Saver** (`shouldAutoplay`); "Play video" shows instead.
  - The video pauses when the dialog closes, and is hidden if it fails to load.
- **Who sees it, and when:**
  - Every active member holding the client role, **once, ever**; existing members see it on their
    next sign-in (owner decision; no `createdAt` condition). Admin-only accounts never see it.
  - Skip, Escape or the button each send one `POST /api/me/intro-seen`, with one background retry.
    If the browser closes first, nothing is recorded and the intro shows again next time.
  - `IntroGate`, mounted from `app/(workspace)/layout.tsx` inside the shell's signed-in,
    not-suspended branch, asks once per page load and opens at a free moment: not on `/checkout`,
    and not while another modal dialog is open.
- **Data:**
  - `settings/intro` is `{ enabled, title (1–80), body (0–600), video: { url, posterUrl? } | null,
    buttonLabel (1–24), updatedAt }`, with no editor uid (`settings/*` is readable by any signed-in
    user).
  - A video link must be https and ≤ 2048 characters; YouTube and Vimeo page links are refused. A
    document in the old slide shape fails validation, so it is never shown and the editor starts
    from its defaults.
  - `introSeen/{uid}` `{ seenAt }` is server-only, and is never reset by an edit or by turning the
    intro off and on.
- **Routes:**

  | Route | Behaviour |
  |---|---|
  | `GET`/`POST /api/admin/intro` | Superadmin. GET → the stored content if it validates, else `null`. POST validates (`lib/intro/content.ts`) and writes in a transaction that re-reads the caller first (SI-7); invalid → 400 with `fieldErrors` |
  | `GET /api/me/intro` | An active caller. `{ show, content }`: show only for a client with no `introSeen/{uid}` and a valid, enabled intro; non-clients get `show: false`. `private, no-store` |
  | `POST /api/me/intro-seen` | An active client. Creates `introSeen/{uid}` once, in a transaction that re-reads the caller first → 204; a repeat writes nothing; no user document is written |
  | `POST /api/admin/intro/video` | See "Intro videos" above |

- **The editor**, `/admin/settings/intro` (superadmin; Configuration → Intro), is one form:
  - Enabled, Title, Text, Video (paste a link, or upload when uploads are on), Cover image (shown
    once there is a video) and Button label;
  - a live preview using the real dialog, which never records "seen", and a Full view;
  - an unsaved marker and a `beforeunload` prompt.

### Shared components (additive)

These props are optional, and every existing caller keeps its old behaviour:
- `ProgressBar`: `tone` (`"gold"` by default, or `"primary"`) and `label`.
- `useFocusTrap` and `Modal`: `initialFocusRef`. The catalogue's quantity dialog starts on its input,
  and the intro on its title.

## 6H. Ranks, delivery statistics and the Special admin pool (M6.3)

Plan: `audit/M6.3_PLAN.md` (Rev 5). Record, with every deviation (DV1–DV28): `audit/M6.3_PROGRESS.md`.
UX: `audit/M6.3_UX.md`. Changelog: `audit/M6.3_CHANGELOG.md`. Money is integer paise and
percentages are integer basis points (6% = 600 bp) throughout; nothing uses floating-point money.

### Delivery statistics (A2, SI-21)

`recordDeliveryStats(t, db, order)` (`lib/delivery-stats-server.ts`) is called by
`deliverOrderInTxn` (`lib/delivery-server.ts`) after the commission credits, in the same
read-before-write style, so both delivery paths (update-delivery and release-due) record it. Its
rules live in `lib/delivery-stats-rules.mjs`, plain ESM shared with the backfill so both use the
same validation, skip rule and document shapes. It writes three server-only collections:
- **`deliveryStats/order_{orderId}`** — the per-order marker, read first. If it exists, nothing
  more is written (exactly once).
- **`memberActivity/{buyerId}`** `{ firstDeliveredAt, firstOrderId }` — created on the buyer's
  first delivered order and never updated after. Its existence is what makes the buyer an **active
  member**.
- **`sellerTotals/{sellerId}`** `{ deliveredSalesPaise, deliveredOrders, updatedAt }` — incremented
  by the order's `amountPaise` and 1: the seller's lifetime delivered sales (the pool's sales rule).

**The skip rule.** An order missing `buyerId` or `sellerId` (a non-empty id without `/`), or without
a whole-number `amountPaise` ≥ 0, is not counted: only the marker is written,
`{ skipped: true, reason: missing-buyerId | missing-sellerId | invalid-amountPaise, createdAt }`.
Delivery and the commission release are never blocked by it.

**The backfill (A3).** `scripts/migrate/backfill-delivery-stats.mjs` (`npm run
migrate:delivery-stats` on the emulator) applies exactly these writes to every order with
`deliveryStatus == delivered`, one transaction per order through the same markers, so it can be
re-run safely and never double-counts.
- **Dates:** `deliveredAt`, else `updatedAt` (orders delivered before M5.2), else `createdAt`; each
  buyer's earliest counted delivery becomes `firstDeliveredAt`. An existing `memberActivity` is
  never changed.
- **Connection:** it imports `resolveTarget` and `openDb` from `prices-to-paise.mjs`, so the flags
  and refusals are the same code: the emulator with a `demo-` project, or dev only. There is no
  production path, and production starts empty in M7.
- **Dry run by default; `--apply` writes.** Exit 1 on skips, orders not `paid`, or write errors.
- **On dev** (the owner's own credentials, loaded by Node; the script never reads an env file):

  ```
  node --env-file=.env.local scripts/migrate/backfill-delivery-stats.mjs --project swaraj-agrotech --i-understand-dev
  node --env-file=.env.local scripts/migrate/backfill-delivery-stats.mjs --project swaraj-agrotech --i-understand-dev --apply
  ```

  The `npm run` form is refused on dev without those credentials. Dev was backfilled in D4: 9 orders
  counted, then 9 `already-done` on the re-run.

### Ranks (Part A)

**Who counts.**
- An **active member** is a user whose first order as a buyer was delivered (`memberActivity`). A
  delivered order can't be refunded (SI-12), so it never stops counting.
- A sponsor's **team count** is the number of active members at **every depth** below them, however
  deep. The sponsor themself doesn't count, and **suspended members still count** (Q1a).
- Ranks are computed for users holding the **client** role only.

**The steps** live in the server-only `moneySettings/ranks` `{ steps }`, never in `settings/*`.
- A step is `{ id, name (1–40), minMembers (whole, ≥ 1, unique), reward }`, where `reward` is
  `{ type: "wallet", amountPaise > 0 }` (whole rupees) or `{ type: "gift", description (1–200) }`.
- At most 20 steps, stored sorted by `minMembers`; an empty list switches ranks off (counts still
  show). The pure rules are `lib/ranks/config.ts`.
- A user's **rank** is the highest step with `minMembers ≤ activeMembers`.
- `GET`/`POST /api/admin/ranks-config` (superadmin): `POST` validates, saves through
  `writeMoneySettings` (logged) and re-reads the caller first; `?dryRun=1` returns the changes and
  how many members each new step would unlock, saving nothing. `GET /api/admin/ranks/history` is
  the change log.

**The refresh** (`refreshRanks`, `lib/ranks/refresh-server.ts`):
- **Lease:** `rankRefresh/state` `{ leaseUntil, lastRunAt, lastResult, lastError }`, a 5-minute
  lease taken in a transaction, so two runs never overlap. A run already going returns
  `{ running: true }` (409 `REFRESH_RUNNING` on Update now).
- **When:** automatically when a member's rank is read (`GET /api/me/rank`, used by `/store/rank`
  and the home rank card) and the last run is more than **6 hours** old; and on demand from the
  superadmin's **Update now** (`POST /api/admin/ranks/refresh`) on `/admin/settings/ranks`. Since
  v0.5.3 Update now re-reads the caller as an active superadmin inside the lease transaction,
  before the lease is taken (SI-7); the automatic refresh has no caller and is unchanged.
- **Cap:** more than **20,000** users (by `count()`) is 422 `TOO_MANY_USERS`, before any user is
  read. Incremental counting is an M7 item.
- **Counting:** reads every user (`sponsorId`, `roles`) and the `memberActivity` ids, then walks
  the sponsor forest in memory, iteratively. A sponsor cycle fails the run with `SPONSOR_CYCLE`,
  naming a user in it; it never loops.
- **`teamStats/{uid}`** `{ activeMembers, rankId, rankName, computedAt }`: clients only, written only
  where something changed, in batches of 400; one left on a former client is deleted.
- **Unlocks:** every step a client has reached with no `rankUnlocks/{uid}_{stepId}` yet,
  **including steps added later** (Q4), is unlocked in its own transaction:
  `rankUnlocks/{uid}_{stepId}` and `rankRewards/{uid}_{stepId}` (`status: "pending"`), each with a
  **snapshot** of the step (name, threshold, reward). Editing or deleting a step later never
  changes an existing unlock (SI-22).

**The reward queue** (`lib/ranks/rewards-server.ts`; `/admin/rank-rewards`, superadmin). Every
action is one transaction whose first read is the caller, re-read as an active superadmin (SI-7),
then the reward (it must be `pending`, else 409 `NOT_PENDING`):
- **Approve (money):** the member must be exactly `active` (fail-closed; otherwise 409
  `MEMBER_SUSPENDED`). The wallet is credited through `creditWalletEntry`, id
  `wallet_txn_rank_{uid}_{stepId}`, `referenceId` the reward id, `label` the rank name; then
  `status: "credited"`, `walletTransactionId`, `decidedAt`, `decidedBy`.
- **Hand over (gift):** the member must be active; an optional note (≤ 200) →
  `status: "handed_over"`.
- **Reject:** a reason (1–200) the member sees → `status: "rejected"`, final. Allowed for a
  suspended member. The unlock itself stays (earned once).
- **Bulk:** `POST /api/admin/rank-rewards/bulk { action: approve | handover, ids (1–100 distinct),
  note? }` runs each id in its own transaction and returns a result per item, so one refusal
  never stops the rest.
- **Routes:** `GET /api/admin/rank-rewards?status=&type=&cursor=` (newest unlocked first, pages of
  25, counts per status; `type` needs a status, else 400 `TYPE_NEEDS_STATUS`) and
  `POST /api/admin/rank-rewards/[id] { action: approve | handover | reject, note?, reason? }`.
- **The two composite indexes:** `rankRewards (status, unlockedAt DESC)` and `rankRewards (status,
  snapshot.reward.type, unlockedAt DESC)`, #24 and #25 in section 6B.

**What people see.**
- **Members — `/store/rank`:** active members, the rank, progress to the next step, every step and
  its reward, and their rewards with status (Waiting for approval / Credited / Handed over / Not
  approved, with the reason). `GET /api/me/rank` (an active client, about themselves) returns
  `{ activeMembers, rank, next, steps, rewards, computedAt, specialAdmin, refreshFailed? }`; rank
  and next follow the current steps. The home page shows a rank card.
- **Superadmin — `/admin/settings/ranks`:** the steps editor (with a dry-run confirmation listing
  each change), the last refresh with **Update now**, and the change history.
- **Users list — the rank filter.** `GET /api/admin/users/ranks` (admin and superadmin) queries
  `teamStats where rankId == R` (or `none`) in document-id order, paged, joined to the Users row
  shape with the admin scope applied; `?steps=1` lists the steps' ids, names and sizes for the
  filter (no rewards), and `?uids=` (≤ 100) returns the "Rank · team" column's figures for the rows
  on screen. Nothing is written to user documents. The M6.1 Users routes are unchanged.
- **Overview (superadmin):** "{n} rank rewards waiting for approval" in Needs attention, and a
  "{n} rank steps configured" health row (`config.rankSteps` from `GET /api/admin/overview`).
- **Reports:** the `ranks` sections (section 6F).

### The Special admin pool (Part B)

> **Superseded in M6.4 (section 6L).** The pool is now yearly, with five bands, on chain sales.
> The monthly runs below are kept for reading only (SI-34); the description is the M6.3 design.

**Settings** — the server-only `moneySettings/adminPool` (pure rules in `lib/admin-pool/config.ts`):
- `minBp`–`maxBp`, the allowed percentage range: default **600–800 bp** (6–8%);
- `minLifetimeSalesPaise`, the sales rule: default **₹1,00,000** (10,000,000 paise);
- `manual`, the hand list: `{ uid, action: include | exclude, reason (1–200), at, by }`, one entry
  per user.

`GET`/`POST /api/admin/admin-pool-config` (superadmin; `POST` with `rules`, `add` or `remove`, a
reason required for add and remove) and `GET /api/admin/admin-pool-config/history`.

**Who is a Special admin** (`isSpecialAdmin`, computed live, never stored as a role): an **active**
user holding **both admin and client** roles and **not** superadmin (the superadmin earns the
company margin), **and** either lifetime delivered sales `sellerTotals.deliveredSalesPaise ≥
minLifetimeSalesPaise` **or** a hand *include*, **and** no hand *exclude*. The list
(`GET /api/admin/admin-pool/special-admins`) reads `users where roles array-contains "admin"` with
their `sellerTotals`; more than **200** is 422. It shows as the "Special admin" badge on the
member's home rank card and Settings → Profile, as a badge in the Users list's Roles cell, and as the
Users list's **Special admins** toggle (superadmin).

**The monthly run** — `adminPoolRuns/{yyyy-mm}`, one per **completed IST month** (Q3a):
1. **Draft** (`POST /api/admin/admin-pool/runs/[month] { action: "save" }`): the net profit in whole
   rupees (stored in paise, > 0 and at most ₹1,000 crore) and a percentage within `minBp`–`maxBp`.
   Saving clears any preview and bumps the run's `version`. An approved month is 409.
2. **Preview** (`action: "preview"`): `poolPaise = floor(netProfitPaise × bp / 10000)`, the
   Special admins now, `sharePaise = floor(poolPaise / n)` each (**equal shares**), and
   `remainderPaise = poolPaise − n × sharePaise`, which **stays with the company** (Q4a). The maths
   uses BigInt, so every result is an exact safe integer. The preview is stored on the draft and
   the version bumped. **Since v0.5.3** a pool that gives each Special admin 0 paise (with at least
   one Special admin) is refused, in preview and again in approve, with 400 `POOL_TOO_SMALL` ("The
   pool is too small to give each Special admin at least ₹0.01. Raise the net profit or the
   percentage."), and nothing is written.
3. **Approve** (`action: "approve"`, with the version): **one transaction** — the caller first
   (SI-7); the run must still be a draft at the same version with a preview; the settings, the
   admin query and every candidate's `sellerTotals` are **re-read inside the transaction** and the
   preview rebuilt; any difference is 409 `STALE_PREVIEW` (re-preview); n = 0 is 400
   `NO_SPECIAL_ADMINS`. Every share is credited through `creditWalletEntry`, id
   `wallet_txn_adminpool_{yyyy-mm}_{uid}`, `referenceId` the month, `label` the month name. The
   run becomes `approved` with its shares, pool, remainder and total, and is **locked forever**
   (SI-24).
4. A draft can be edited or discarded (`DELETE`) until approved; an approved run can't.

`GET /api/admin/admin-pool/runs` lists every run, the last 12 completed months and the latest
unpaid one. The page is `/admin/admin-pool` (superadmin; Operations → Admin pool): the run panel,
past runs (each viewable read-only, with every share), the Special admins now, the rules, the hand
list and the change history. The overview shows "{Month} Special admin pool not run yet" until the
latest completed month is approved (`config.poolNotRunMonth`).

### The settings change log (SI-25)

`lib/money-settings-server.ts`: `readMoneySettings(name)` and `writeMoneySettings(t, name, next, {
byUid, reason? })`, for `name` = `ranks` or `adminPool`. Every write also adds
`moneySettingsLog/{auto}` `{ setting, before, after, byUid, at, reason? }` in the **same
transaction**; `reason` is required when a hand-list entry is added or removed. Both collections
are server-only. Each settings page shows its own "Change history", read with one equality filter
and sorted in memory (no index).

**Since v0.5.3**, `writeLoggedSettings(t, name, next, { byUid })` in the same file does the same for
the two money settings kept in `settings/*`, `name` = `commission` or `delivery`: it reads
`settings/{name}` for `before`, writes it with `updatedAt`/`updatedBy`, and adds the log entry in
the same shape, in the route's transaction. It is separate because `writeMoneySettings` takes only
the `moneySettings` names (`MoneySettingName` in `lib/types.ts`) and writes that collection. No page
shows these two histories yet.

### New collections and rules

`deliveryStats`, `memberActivity`, `sellerTotals`, `teamStats`, `rankRefresh`, `rankUnlocks`,
`rankRewards`, `moneySettings`, `moneySettingsLog` and `adminPoolRuns` are all **server-only**
through `firestore.rules`' catch-all deny (`match /{document=**}`); M6.3 added **no** client rule,
and `tests/firestore.rules.test.ts` proves each one denied to signed-in users (superadmins
included) and to the unauthenticated.

### The units-sold reward system (removed in M6.3)

The M5 rewards, based on product **units sold** by the seller, were replaced completely by ranks
(owner answer, 2026-10-14). Removed in D5:
- `creditRewardProgress` (`lib/wallet-server.ts`) and its call in `deliverOrderInTxn` — the
  delivery-transaction hook;
- `settings/rewards`, `app/api/admin/rewards-config`, the pages `/admin/settings/rewards` and
  `/store/rewards` (both now 404), their nav items and icons, the home units card and the overview
  reward-tier row;
- the types `RewardTier`, `RewardConfig`, `RewardProgress` and `RewardTransaction`;
- the `rewards` report sections and their metrics (`unlocksByTier` and friends);
- the audit and seed scripts' unused `settings/rewards` read;
- **the two `firestore.rules` blocks** `rewardProgress` (owner `get`/`list`) and
  `rewardTransactions` (owner `get`/`list`), so the catch-all now denies them (deployed to dev in
  D7a);
- the tests `tests/m5.rewards.test.ts`, `tests/m51b.reward-catchup.test.ts` and the reward case of
  `tests/m5.wallet.test.ts`.

**Dev data left unused (Q8a):** `rewardProgress`, `rewardTransactions`, `rewardUnlocks` and
`settings/rewards` stay in the dev database; nothing reads them. Production starts empty in M7.

## 6I. Security and money-path fixes (v0.5.1)

From the `v0.5.0` diagnosis, owner-approved 2026-10-21. Record: `audit/v0.5.1_PROGRESS.md`.
Changelog: `audit/v0.5.1_CHANGELOG.md`. `lib/commission-engine.ts`, `lib/commission-server.ts`,
`lib/wallet-server.ts`, `lib/delivery-server.ts` and `lib/money.ts` are byte-identical to `v0.5.0`.

| # | Where | What changed |
|---|---|---|
| 1 | `firestore.rules`, users create | **One invite, one account.** The rule also requires `getAfter(invite).status == 'consumed'` and `getAfter(invite).consumedBy == request.auth.uid`: the user document and the invite's consumption must be the same write. `app/invite/[token]` already does both in one transaction (unchanged, under the auth freeze), so a pending invite can no longer be reused for a second account. |
| 2 | `POST /api/checkout/init` | **Whole-number quantities (SI-26).** Each item's `qty` must be an integer from 1 to 999, else 400 "Invalid quantity for {product}", before any stock or price maths. |
| 3 | `POST /api/checkout/verify` | **A cancelled order can't be revived** (owner decision 1). Inside the transaction, right after the purchase's orders are read, any order whose `status` isn't `pending` refuses the payment with **409 `PURCHASE_CHANGED`** ("Part of this order changed before payment. Please check out again."). Nothing is written: no stock deducted, no commission created, no status changed. |
| 4 | `lib/delivery-config.ts`, release-due, update-delivery | **Nobody releases commission they earn** (owner policy Q11, decision 2; SI-11). `autoConfirmDays` is 1–30. Release-due skips an order whose seller is the caller or on which the caller receives any commission; update-delivery refuses such an admin with 403 `CALLER_EARNS_COMMISSION` (section 4.4). |
| 5 | `firestore.rules`, `isAdmin()` / `isSuperadmin()` | **Suspended admins lose admin powers in the rules.** Both functions also require the caller's `status == 'active'` (fail-closed: a missing status fails). This covers the products writes, purchases and orders reads by admins, and the superadmin's sponsor update. |
| 6 | `firestore.rules`, addresses update | **Address edits are validated.** `affectedKeys()` must also be `hasOnly` the editable fields (`name`, `street`, `city`, `state`, `postalCode`, `country`, `phone`, `isDefault`, `updatedAt`), and each field the update writes passes create's type and non-empty checks; removing a required field is refused. |
| 7 | `POST /api/checkout/verify` | **Error handling.** A missing, empty or non-string `razorpayOrderId`, `razorpayPaymentId` or `razorpaySignature` is 400 "Missing payment details" before anything else (after the caller pre-check). The route's own worded refusals ("Purchase already paid", "Insufficient stock …", `PURCHASE_CHANGED`) keep their text; any other error is a generic 400 "Payment could not be verified.", logged on the server and never sent to the client. `CheckoutError` (503) and the caller-error mappings are unchanged. |

---

## 6J. Tidy tables, the Users table and who joined (v0.5.2)

Owner approval 2026-10-21 (UX approved in chat; decisions 1a and 2a). Record:
`audit/v0.5.2_PROGRESS.md`. Changelog: `audit/v0.5.2_CHANGELOG.md`. No protected file, rule, index
or dependency changed.

| # | Where | What changed |
|---|---|---|
| A | `components/ui/Table.tsx` | **Alignment fix, every table.** `Th` and `Td` built their alignment class at runtime (`text-${align}`, `@sm:text-${align}`); Tailwind never generates those, so every desktop cell stayed right-aligned under left-aligned headings. Both now pick from literal class maps, and desktop cells are vertically centred (`@sm:align-middle`). The phone card layout is unchanged. Every page already passes `align="right"` on money and count columns. |
| B | `app/(workspace)/admin/users/page.tsx`, `lib/users/users-view.ts` | **The Users table (decision 2a):** Member (name over email, truncated, full text in a `title`), Roles (Client / Admin / Superadmin, display only), Rank (the rank or "No rank", over "{n} in team"; a skeleton while loading), Sponsor, Status ("Active" / "Suspended" / "Unknown") and one **Manage** menu per row with the actions it allows (unchanged permissions; each item opens the existing dialog). On a phone each user is a card with Manage at the foot. Search, filters, the Special admins toggle, the dialogs, paging and every API call are unchanged. |
| C | `GET /api/me/invites`, `/store/invites` | **Who joined (decision 1a):** see "Client invites" in section 6F. |

## 6K. Security and correctness patch (v0.5.3)

From the `v0.5.2` diagnosis, owner-approved 2026-10-22 (findings 1, 2, 3, 4, 6, 7, 8 and 9;
decisions 1a, 2a, 3a and 4). Record: `audit/v0.5.3_PROGRESS.md`. Changelog:
`audit/v0.5.3_CHANGELOG.md`. `lib/commission-engine.ts`, `lib/commission-server.ts`,
`lib/wallet-server.ts`, `lib/delivery-server.ts`, `lib/money.ts` and `app/invite/[token]/page.tsx`
are byte-identical to `v0.5.2`.

| # | Where | What changed |
|---|---|---|
| 1 | `firestore.rules`, users update | **No sponsor changes from the browser (SI-5).** `allow update: if false`. Nothing in the app updates a user document with the client SDK; a superadmin changes a sponsor through `PATCH /api/admin/users/[uid]`, which checks cycles in a transaction. |
| 2 | `lib/order-transitions.ts` (`deriveDeliveryActor`) | **An admin who buys acts as the buyer (SI-11).** Seller, then buyer, then admin: an admin + client can't mark their own purchase shipped, and confirms it as the buyer (`deliveredBy: "buyer"`). A seller who is an admin still can't deliver their own order. |
| 3 | `firestore.rules`, users create | **Sign-up matches the signed-in account.** `request.auth.token.email` must be a string equal to the profile's `email`, compared lower-cased (the page passes the typed email to Firebase Auth and writes the same string; Auth keeps it in lower case). `name` 1–80 characters, `phone` at most 13 (the page writes `""` or `+91` and up to 10 digits). |
| 4 | `firestore.rules`, users create; `assertSponsorAssignable` | **The sponsor must still be an active client (SI-4).** The rule re-checks the invite's sponsor when the invite is used; the guard refuses a sponsor who isn't active with 400 `NOT_ACTIVE` (the invites' code, mapped like the guard's other codes by `sponsorErrorStatus`). |
| 5 | `PATCH /api/admin/users/[uid]`, `GET /api/admin/users`, `lib/users/users-view.ts` | **Only a superadmin reverses a superadmin's suspension (SI-27, decision 3a).** Suspending writes `suspendedBy` and `suspendedByRole`; reactivating removes both. A plain admin reactivating a suspension whose `suspendedByRole` isn't `"admin"` gets 403 `SUPERADMIN_SUSPENSION` ("Only a superadmin can reactivate this account."). A plain admin re-suspending someone already suspended leaves the record as it is. The Users rows carry `suspendedByRole`, never `suspendedBy`; the Manage menu offers a plain admin Activate only on an admin's suspension. |
| 6 | checkout/init, orders/cancel, orders/update-delivery, payouts/request | **Type checks and generic errors.** The body is checked before anything else (after the token): ids are non-empty strings of at most 128 characters with no `/`; checkout `items` is an array of 1–50 objects with string ids; anything else (malformed JSON, a body that isn't an object) is 400 "Invalid request". More than 50 products is 400 "A cart can hold up to 50 products.". Each route's worded refusals keep their text and status; any other error is 500 "Something went wrong. Please try again.", with the detail logged on the server only. |
| 7 | checkout/init; `POST /api/admin/ranks/refresh` | **SI-7.** Checkout loads the caller, then in **one transaction** re-reads them as an active client (decision 1a), reads the address, products, listings and sellers, and writes the purchase and its orders; every message, the response and the written documents are as before. Update now re-reads the caller inside the lease transaction, before the lease is taken. |
| 8 | `lib/admin-pool/runs-server.ts` | **A pool too small to share** (0 paise each, with at least one Special admin) is refused in preview and approve with 400 `POOL_TOO_SMALL`; nothing is written. The admin pool page shows the message in its existing alert. |
| 9 | commission-config, delivery-config; `lib/money-settings-server.ts` | **Settings stored cleanly and logged (SI-25).** Commission stores only `overallPercentage` and `distributions.length1`–`length5`. Both settings are saved through `writeLoggedSettings`, which logs `{ setting, before, after, byUid, at }` in the same transaction. |

**Decision 1a — clients only at checkout.** Only an account holding the `client` role can check out:
`POST /api/checkout/init` re-reads the caller with `roles: ["client"]`, so an active admin-only
account gets 403 `FORBIDDEN`, whatever the UI lets it reach.

**Decision 2a — two privacy edges, accepted and documented, not changed:**
- **5a. An invite link reveals the joined member's uid.** `invites/{token}` is readable by anyone
  with the link (`allow get: if true`, so the sign-up page can check it before an account exists),
  and once used it holds `consumedBy`, the new member's uid. Accepted because a uid is an
  identifier, not a credential (it grants nothing without that account's sign-in), and a fix would
  need the frozen sign-up page (`app/invite/[token]`) changed.
- **5b. Commission records carry the seller, the buyer and the order total.** A member reading their
  own commission sees the order's `sellerId`, `buyerId` and total. Accepted because a member's
  commission already reveals the order total (it is a fixed percentage of it), the records carry
  ids, not names, and the reports' "fewer than 3" rule (section 6F) is about names.

**Decision 4.** When a sponsor buys from someone in their own team, the sponsor is in the seller's
chain and so earns commission on their own purchase. Whether they should is a question for the
client (`docs/PROJECT_STATUS.md`, client meeting questions); the commission engine is unchanged. **Finding 10** (the unused `razorpay` package and its `follow-redirects` advisory) is an
M7 item.

## 6L. Roles, GST, sizes and packs, the yearly pool, leaderboards (M6.4)

Owner decisions of 2026-10-23 and 2026-10-25 (plan §1; answers §7.3). Plan:
`audit/M6.4_PLAN.md` (Rev 2). UX: `audit/M6.4_UX.md` (Rev 2). Record, with every deviation
(D1–D47): `audit/M6.4_PROGRESS.md`. Changelog: `audit/M6.4_CHANGELOG.md`. Built on the branch
`m6.4` from `master` at `cde352a`; merged `--no-ff` into `master` as `6326b42` and tagged `v0.6.0`
locally after the owner's final QA (2026-10-26); **not pushed**.

### Roles (E1, SI-28)
Three role sets only (section 2). `lib/roles.ts` holds them (`roleSetOf`, `isGrantableRoleSet`).
The role PATCH accepts `["client"]` or `["admin","client"]` (anything else 400 `INVALID_ROLES`; a
list naming superadmin 403); a superadmin target is refused. Sign-up writes the invite's set (the
`users` create rule compares it exactly, X2). The sign-up name field has `maxLength={80}` (X1).

### GST and the commission base (E2, SI-29)
- A product's `gstBp` is any rate from 0 to 100% with up to 2 decimals, stored in basis points
  (18% = 1800); quick picks 0, 5, 18 and 40% (`components/catalogue/GstField.tsx`, `lib/gst.ts`).
- Products are written by the server only (`POST /api/admin/products`, `PATCH
  /api/admin/products/[id]`; rules X3), validated by `lib/catalogue/product-input.ts`.
- **Commission is on the price without GST (decision 1b):** each item's
  `commissionBasePaise = floor(lineTotalPaise × (10000 − gstBp) / 10000)`; ₹1,000 at 18% → ₹820.
  The order's base is the sum; the pool is computed from it (X5). An older order without a base uses
  `amountPaise`, exactly as before. `lib/commission-engine.ts` and the 18% chain are unchanged.
- Buyers see "Incl. {rate}% GST" on product and order lines; Commissions showed "Commission on {₹}
  after GST" until v0.7.0, which removed it (the base is private, section 6M).

### Sizes, packs and offers (E3a/E3b, SI-30)
- The admin defines 1–10 **sizes** per product (an amount and a unit — ml, l, g, kg, piece — and a
  price of ₹0.01–₹1,00,000; `lib/catalogue/sizes.ts`, `components/catalogue/SizesEditor.tsx`).
  Migrated products have one size, "Standard", at their old price.
- A seller **offers** a size as a pack of N (1–100) with stock in packs (`PUT`/`PATCH
  /api/me/listings/[productId]`, `ListingOffersDialog`). Pack price = size price × N, computed on
  the server; sellers never set prices. Listings are written by the server only (rules X7).
- The buyer chooses a size-and-pack option, then the seller (`UnitPicker`, "Select unit"), and a
  number of packs. Cart, checkout and every order screen show size and pack.
- Checkout (X4) prices each line from the catalogue, refuses a pack size that differs from the
  offer, and snapshots the size and pack; verify (X8) deducts packs per offer (a changed, paused or
  removed offer is 409 `PURCHASE_CHANGED`); a refund (X9) restores packs to the same offer, and
  records a skipped one.

### Chain sales, bands and the yearly pool (E4, SI-31, SI-32, SI-34)
- **Financial year:** 1 April–31 March, IST (`lib/fy.ts`; ids like `FY2025-26`).
- **Chain sales** for a year: the delivered sales (`amountPaise`, GST included) where the seller is
  the member or anyone below them at every depth, delivered in that year. Each delivery adds to
  `sellerYearTotals/{fy}_{sellerId}` (`recordDeliveryStats`, approach (a): `deliverOrderInTxn` is
  untouched); the rank refresh sums the sponsor forest (`sumSubtrees`) into `teamStats`.
- **Settings** (`moneySettings/adminPool`, logged, SI-25): `poolBp` (default 10%), the threshold
  `minChainSalesPaise` (default ₹1), five bands (name, minimum, share; shares total exactly 100%;
  defaults ₹1 / ₹10,001 / ₹25,001 / ₹50,001 / ₹75,001 at 20% each until the superadmin saves their
  own, Q3), and the hand list. `POST /api/admin/admin-pool-config` actions `rules`, `bands`, `add`,
  `remove`.
- **Special admin** (`isSpecialAdmin`): active Admin + client, not superadmin, this FY's chain
  sales ≥ the threshold or added by hand, and not kept out. Band: the highest band whose minimum
  they reach; below band 1 → band 1 (Q1).
- **The yearly run** (`adminPoolYears/{fy}`, `lib/admin-pool/years-server.ts`; `GET
  /api/admin/admin-pool/years`, `GET`/`POST`/`DELETE /api/admin/admin-pool/years/[fy]`): for a
  completed FY with any year totals (Q29), the superadmin saves the net profit, previews (pool =
  floor(net profit × poolBp / 10000); each band's share floored; each member's share floored; empty
  bands and every remainder kept by the company), and approves in one transaction that re-checks
  the settings, the `chainSalesInputs` version and the candidates (409 `STALE_PREVIEW`), then
  credits `wallet_txn_adminpool_{fy}_{uid}` once. A year that can't be paid can be **closed without
  paying** with a reason (Q5). Approved or closed years are locked.
- **Monthly runs** are read-only (`POST`/`DELETE /api/admin/admin-pool/runs/[month]` → 410); past
  months stay viewable, collapsed, on `/admin/admin-pool`.
- **Own view (Q10):** a Special admin sees their own chain sales in rupees and the rupees to the next
  band on `/store/rank` (`SpecialAdminCard`); nobody else's.

### The rank split and leaderboards (E5, SI-33)
- `/store/rank` shows direct active members, those further down, and the total
  (`directActiveMembers` from `countDirect`).
- `/store/rank/leaderboard` (a sub-page of Rank): **client boards** for every active client
  (`GET /api/me/leaderboards/ranks?rankId=&page=`) by active members; **Special admin boards** for
  Special admins and the superadmin (`GET /api/me/leaderboards/special-admins?bandId=&page=`) by
  chain sales, showing only the whole percentage to the next band. Competition positions (ties
  share), "N ahead of you", what you need next. 25 rows a page by page number (no ids), at most
  40 pages. A suspension clears the member's board ids in its transaction, so they leave at once.
- Four `teamStats` indexes (both directions of `boardRankId`/`activeMembers` and
  `boardBandId`/`chainSalesPaise`), so neither the page query nor the "ahead" count can miss one.
- **D44 decision (owner, 2026-10-26):** no admin-side band board. The superadmin sees every Special
  admin's band and chain sales under "Special admins now" on `/admin/admin-pool`; the leaderboard
  page is in the client workspace.

### Migrations (dev only, dry run by default)
`scripts/migrate/m64-roles.mjs`, `m64-gst.mjs`, `m64-sizes.mjs`, `m64-pool-settings.mjs`, the
extended `backfill-delivery-stats.mjs` (the FY on markers, the year totals), and the QA-only
`m64-qa-fy-seed.mjs` (marked FY 2025–26 demo totals, `--remove` deletes them). Each uses the price
migration's guard (the emulator with a `demo-` project, or `--project swaraj-agrotech
--i-understand-dev`; no production path). Their state on dev is in `docs/PROJECT_STATUS.md` and
`docs/HANDOVER.md`.

### Protected files (as they stand after M6.4)
- **Byte-identical since `cde352a`:** `lib/commission-engine.ts`, `lib/money.ts`,
  `lib/order-transitions.ts`, `lib/delivery-server.ts`, `lib/wallet-server.ts`,
  `lib/delivery-config.ts`, `lib/server-guards.ts` (except the optional X10 comment),
  `components/AuthProvider.tsx`, `app/login/**`, `app/forgot-password/**`, `lib/firebase.ts`,
  `storage.rules`, `app/api/orders/**`, `app/api/payouts/**`, `app/api/admin/payouts/**`,
  `app/api/admin/orders/route.ts`, `app/api/admin/orders/release-due/route.ts`.
- **Changed only by an approved exception:** `app/invite/[token]/page.tsx` (X1), `firestore.rules`
  (X2 users create roles; X3 products; X7 productListings), `app/api/checkout/init/route.ts` (X4),
  `lib/commission-server.ts` (X5), `lib/types.ts` (X6, additive), `app/api/checkout/verify/route.ts`
  (X8), `app/api/admin/orders/refund/route.ts` (X9).
- Any further change to these needs the owner's approval first (plan §4).
- v0.7.0 changed four of them by approved exception (section 6M).

---

## 6M. A base price per size; commission on the base price minus GST (v0.7.0)

Owner approval of 2026-10-28 (option a). Record: `audit/v0.7.0_PROGRESS.md`. Changelog:
`audit/v0.7.0_CHANGELOG.md`. Built on the branch `v0.7.0-base-price` from `master` at `f03d06f`;
merged `--no-ff` into `master` as `091d3a6` and tagged `v0.7.0` locally after the owner's QA
(2026-10-28); **not pushed**.

- **The base price** is what the company pays for one unit of a size, GST included: whole paise,
  ₹0.01–₹1,00,000, never above that size's selling price ("Base price can't be more than the
  selling price."). It lives in `productCosts/{productId}` `{ sizes: { [sizeId]: basePricePaise },
  updatedAt, updatedBy }`, server-only (SI-35).
- **Commission** is paid on the base price minus the GST percentage (SI-29 as amended):
  `lineBase = floor(basePrice × packSize × qty × (10000 − gstBp) / 10000)` in BigInt
  (`lineCommissionBasePaise`, `lib/catalogue/base-prices.ts`, through `commissionBasePaise` in
  `lib/gst.ts`). ₹1,200 at 18% → ₹984; at an overall 20% the pool is ₹196.80, split along the
  5-level chain by the existing distributions. `lib/commission-engine.ts` is unchanged. The overall
  percentage stays the superadmin's setting on `/admin/commission`.
- **The product routes.** `POST /api/admin/products` and `PATCH /api/admin/products/[id]` accept an
  optional `basePricePaise` per size, only from an active superadmin (pre-check, then re-checked in
  the transaction after the caller read, SI-7; an admin gets 403 "Only the superadmin can set base
  prices."). PATCH reads `productCosts` after the product: a sent base replaces the stored one; a
  kept size without one keeps its own, and its selling price may not go below it (400 "This price is
  below the size's base price. Ask the superadmin."); a removed size loses it. Each stored size gets
  `ready` from the result; `productCosts` is written in the same transaction (on POST only when a
  base was sent, on PATCH only when it changes). A client can't send `ready`.
- **`GET /api/admin/products/[id]/base-prices`** (new): an active superadmin only (no token 401,
  anyone else 403, a suspended superadmin 403); returns `{ sizes: { [sizeId]: basePricePaise } }`
  for the product's current sizes; `Cache-Control: private, no-store`; writes nothing.
- **Checkout init** reads `productCosts/{productId}` right after the product. A missing or invalid
  base for the item's size (or one above its selling price) is 400 "{product} isn't on sale yet.";
  it is checked after the price and GST checks, so their refusals come first. Order items keep
  `gstBp` and `lineTotalPaise`; neither the order nor its items carry `commissionBasePaise` any
  more. After every read, with each order, it writes `orderCommissionBases/{orderId}` `{ orderId,
  purchaseId, commissionBasePaise, lines: [{ productId, sizeId, basePricePaiseSnapshot, packSize,
  qty, gstBp, lineBasePaise }], createdAt }`, server-only.
- **Checkout verify** reads `orderCommissionBases/{orderId}` for every order right after the
  orders, before the listings and any write; a record whose `orderId` or `purchaseId` doesn't match
  is the generic refusal. It passes the bases to `generatePendingCommissionsForOrders`, which
  resolves each order's base in the SI-29 order. New commission records keep `orderTotalPaise` and
  no longer store `commissionBasePaise`.
- **Screens.** The superadmin's product form: each size row is Amount · Unit · Base price (₹) ·
  Selling price (₹) · Remove (on a phone: Amount and Unit, then the two prices), loaded from the new
  route; a base is required for every size ("Add a base price."). An admin's form has Amount · Unit
  · Selling price (₹) · Remove and never loads a base. The GST helper reads "Included in both
  prices." for the superadmin and "Included in the price." for an admin. The products table's Sizes
  cell adds "· {n} waiting for a base price". A size that isn't ready isn't offered in the buyer's
  "Select unit"; in the seller's offers dialog it shows, disabled, as "{label} · Not on sale yet",
  and an offer the seller already has on it is kept unchanged. `/store/commissions` no longer shows
  "Commission on {₹} after GST". The GST quick picks are 0, 5, 12, 18 and 40%.
- **Older orders keep their commission:** an order from M6.4 to v0.6.0 uses the base on its own
  document; one from before M6.4 uses `amountPaise`.
- **Known limit (accepted):** a commission recipient can estimate the base price from their
  record's pool amount, the overall percentage and the order's GST rate; no stored field reveals it.
- **Dev data:** products saved before v0.7.0 have no base prices, so none of their sizes is ready
  and nothing can be bought until the superadmin enters base prices on `/admin/products`.
- **Protected files changed by approved exception:** `app/api/checkout/init/route.ts`,
  `app/api/checkout/verify/route.ts`, `lib/commission-server.ts`, `lib/types.ts` (additive; the
  client-readable base fields marked legacy). `lib/commission-engine.ts`, `lib/wallet-server.ts`,
  `lib/delivery-server.ts`, `lib/money.ts`, `lib/order-transitions.ts`, `firestore.rules` and every
  other protected file are byte-identical. No rules change: the catch-all denies both new
  collections.

---

## 7. AI Crop Scanner (v0.8.0 own-model release) & WhatsApp (Deferred)

**Reversal of earlier third-party API proposal (Owner approved, 2026-11-03, D1):** Rather than relying on an external, paid, or closed third-party vision API with privacy leakage risks, Swaraj Agrotech runs its **own on-device quantized neural network model** (`crop-v1`) directly in the client's web browser using TensorFlow.js.

### 7.1 Key Architecture & Privacy (Invariant SI-36)
- **On-Device Inference:** The client photographs a crop leaf using `<input type="file" accept="image/*" capture="environment">`. Image preprocessing (center crop to square, bilinear resize to 224×224, and normalization to `[-1, 1]` matching MobileNetV2 `preprocess_input`) and tensor evaluation run strictly in the browser inside `tf.tidy`.
- **Zero Photo Leakage:** Photos **never leave the client's device**. No Firebase Storage uploads, no base64 payloads to Firestore, and no server-side vision processing.
- **Bilingual Diagnosis & Remedies:** Diagnosis results present condition titles, symptom summaries, and actionable remedies in both English and Marathi (मराठी).
- **Supported Scope (Beta):** 14 supported PlantVillage crops across 38 distinct condition classes plus 1 `unknown` negative background class.
- **Confidence Gate:** Predictions below the superadmin-configured confidence threshold (`minConfidenceBp`, default 7000 bp / 70.00%) or categorized as `unknown` fail closed to an uncertain state: *"Not sure — contact an expert"* with agronomic helpline contact affordances.
- **Commercial Isolation:** Recommended catalogue products mapped to condition classes strictly expose active catalogue products at their standard selling prices. Per SI-35 and SI-36, **no base prices or cost information ever reach scanner responses**.
- **Audited Administration:** Scanner master kill-switch and confidence threshold are configurable by superadmins at `/admin/scanner`, with every change logged transactionally to `moneySettingsLog` (SI-25 / SI-36). Condition mappings (names, advice, and catalogue product associations) are managed at `/admin/scanner` with agronomist approval (D9).

### 7.2 WhatsApp Integration
- Notification events and automated WhatsApp messaging remain deferred post-v0.8.0 pending client infrastructure confirmation.

---

## 8. Tech Stack & Hosting

| Layer | Choice |
|---|---|
| **Frontend / Web** | Next.js (React), Tailwind CSS, Framer Motion |
| **Mobile (Later)** | Flutter (Native WebView wrapping the web app) |
| **Auth** | Firebase Auth (Email/Password) |
| **Database** | Firebase Firestore |
| **File storage** | Firebase Storage (M6.2): product and intro images written by the server; intro videos uploaded by a superadmin under one narrow create rule. **Switched off in `v0.4.1`** (needs a Blaze project; section 6G) |
| **Server Logic** | **Next.js App Router route handlers** (`app/api/**/route.ts`) using the **Firebase Admin SDK** (`lib/firebase-admin.ts`). No Cloud Functions and no server actions are used. |
| **Payments** | Razorpay |

---

## 9. Data Model

Every collection the code actually reads or writes, each with a write site. "Server-only" means the
document is written exclusively by an API route through the Admin SDK.

| Collection | What it holds | Written at |
|---|---|---|
| `users/{uid}` | Roles, `sponsorId`, `status`, profile; while suspended through the app, `suspendedBy` (uid) and `suspendedByRole` (`superadmin` or `admin`) (v0.5.3, SI-27). Created by the sign-up page; never updated from the client SDK (v0.5.3) | `app/api/admin/users/[uid]/route.ts:198`, `app/api/me/profile/route.ts:47` |
| `users/{uid}/addresses/{id}` | The buyer's shipping addresses (client-owned subcollection) | `components/AddressManager.tsx:89`; read at checkout in `app/api/checkout/init/route.ts:113` |
| `products/{id}` | The global catalogue, Admin-maintained. **Since M6.4:** `sizes[]` (1–10, each `{ id, amount, unit, label, pricePaise }`, and since v0.7.0 `ready`; `id` `sz_…` or `standard`), `fromPricePaise` (the lowest size price, derived), `gstBp` (0–10000), `updatedBy`. The M5.2 `pricePaise` was removed by the sizes migration (legacy readers go through `productPricePaise`). `imageUrl` is a pasted link or, with uploads on, one of our download-token URLs (M6.2). **Written by the server only** since M6.4 (rules deny the browser) | `POST /api/admin/products`, `PATCH /api/admin/products/[id]` |
| `productListings/{productId}_{sellerId}` | Links a product to an authorised seller. Deterministic ID. **Since M6.4:** `offers` `{ [sizeId]: { packSize 1–100, availablePacks, active } }`, one offer per size; the old `availableQty` was removed by the sizes migration. Verify deducts and a refund restores packs on the same offer (SI-30). **Written by the server only** since M6.4 | `PUT`/`PATCH /api/me/listings/[productId]`; verify; `app/api/admin/orders/refund/route.ts` |
| `carts/{buyerId}` | The buyer's active multi-seller basket; since M6.4 each line also has `sizeId`, `sizeLabel`, `packSize` (the key is `{productId}_{sellerId}_{sizeId}`), `qty` in packs and `pricePaiseSnapshot` the pack price | `components/CartProvider.tsx` (client SDK, rules-guarded) |
| `purchases/{id}` | Parent checkout/payment aggregate. `refundedPaise` (M5.2) sums its refunded orders | `app/api/checkout/init/route.ts:196`; `refundedPaise`: `app/api/admin/orders/refund/route.ts` |
| `orders/{id}` | Seller-specific segment of a purchase; carries `status` (`pending`, `paid`, `cancelled`, `refunded`) and `deliveryStatus`. M5.2 adds `shippedAt`, `deliveredAt`, `deliveredBy` (`buyer`/`admin`/`system`), `deliveredByUid` and `refundedAt`. **M6.4 item snapshots:** `sizeId`, `sizeLabelSnapshot`, `unitPricePaiseSnapshot`, `packSize` (`pricePaiseSnapshot` is the pack price, `qty` the packs), `gstBp`, `lineTotalPaise`, `commissionBasePaise`; the order has `commissionBasePaise` (the sum). Older orders have none and read as `standard`, pack 1, the pool from `amountPaise`. **Since v0.7.0** neither the order nor its items carry `commissionBasePaise` (it is in `orderCommissionBases`, SI-35); the field stays only on orders from M6.4 to v0.6.0 | `app/api/checkout/init/route.ts:210`; delivery fields: `update-delivery`, `lib/delivery-server.ts`; `refundedAt`: the refund route |
| `commissions/{comm_...}` | Server-controlled commission ledger. Status `pending` → `available` on delivery, or → `reversed` (with `reversedAt`) on a refund before delivery, which M5.2 now writes. From M6.4 to v0.6.0 a record kept the `commissionBasePaise` its pool was computed from; **since v0.7.0** a new record doesn't (SI-35) | `lib/commission-server.ts:86`; `reversed`: `app/api/admin/orders/refund/route.ts` |
| `wallets/{uid}` | Server-controlled balance | `lib/wallet-server.ts:42` (commissions), `:114` (`creditWalletEntry`, M6.3) |
| `walletTransactions/{wallet_txn_...}` | Server-controlled ledger history; `type` is one of five (section 5), with an optional `label` snapshot on `rank_reward` and `admin_pool` (M6.3) | `lib/wallet-server.ts:22` (commissions), `:93` (`creditWalletEntry`), `app/api/payouts/request/route.ts`, `app/api/admin/payouts/process/route.ts:71` |
| `bankAccounts/{uid}` | **Server-only.** Payout destination: `uid`, `holderName`, `accountNumber`, `last4`, `ifsc`, `bankName`, timestamps | `app/api/me/bank-details/route.ts:192` |
| `payouts/{req_...}` | Withdrawal requests and their state machine, with a masked `bankSnapshot` | `app/api/payouts/request/route.ts:115`, `app/api/admin/payouts/process/route.ts:33` |
| `invites/{token}` | Invite tokens, their role and sponsor. Created by admins (`app/api/admin/invites/route.ts`) or by clients for their own team (`app/api/me/invites/route.ts`, M6.1); consumed at sign-up by `app/invite/[token]` | `app/api/admin/invites/route.ts`, `app/api/me/invites/route.ts` |
| `settings/commission` | `CommissionConfig` (section 4.2); whole-number percentages; only `overallPercentage` and `distributions.length1`–`length5` are stored (v0.5.3) | `app/api/admin/commission-config/route.ts:83`, through `writeLoggedSettings` (logged, SI-25) |
| `deliveryStats/order_{orderId}` | **Server-only.** The per-order delivery-statistics marker (SI-21), or `{ skipped: true, reason }` (M6.3, section 6H) | `lib/delivery-stats-server.ts`; `scripts/migrate/backfill-delivery-stats.mjs` |
| `memberActivity/{uid}` | **Server-only.** `{ firstDeliveredAt, firstOrderId }`: the user is an active member; never updated after creation (M6.3) | as above |
| `sellerTotals/{uid}` | **Server-only.** `{ deliveredSalesPaise, deliveredOrders, updatedAt }`: lifetime delivered sales (M6.3) | as above |
| `teamStats/{uid}` | **Server-only.** `{ activeMembers, rankId, rankName, computedAt }`, clients only (M6.3). **M6.4 adds** `fy`, `chainSalesPaise` (this FY's chain sales), `directActiveMembers`, `displayName` (first name + last initial), `listed` (status active), `boardRankId`, `specialAdmin`, `bandId`, `boardBandId`. A suspension clears the two board ids at once | `lib/ranks/refresh-server.ts`; the board ids also `PATCH /api/admin/users/[uid]` |
| `rankRefresh/state` | **Server-only.** The refresh lease and last run (M6.3) | `lib/ranks/refresh-server.ts` |
| `rankUnlocks/{uid}_{stepId}` | **Server-only.** One per unlocked step, with the step snapshot; never revoked (SI-22, M6.3) | `lib/ranks/refresh-server.ts` |
| `rankRewards/{uid}_{stepId}` | **Server-only.** The reward queue: `{ uid, stepId, snapshot, status: pending \| credited \| handed_over \| rejected, unlockedAt, decidedAt?, decidedBy?, walletTransactionId?, note?, reason? }` (M6.3) | `lib/ranks/refresh-server.ts` (create), `lib/ranks/rewards-server.ts` (decide) |
| `moneySettings/{ranks \| adminPool}` | **Server-only.** The rank steps and the Special admin pool settings (M6.3) | `lib/money-settings-server.ts` |
| `moneySettingsLog/{auto}` | **Server-only.** `{ setting, before, after, byUid, at, reason? }` per settings change (SI-25, M6.3); `setting` is `ranks`, `adminPool`, or since v0.5.3 `commission` or `delivery` | `lib/money-settings-server.ts` |
| `adminPoolRuns/{yyyy-mm}` | **Server-only.** A month's pool run: draft (net profit, bp, version, preview) → approved (shares, pool, remainder, total; locked) (SI-24, M6.3). **Read-only since M6.4** (SI-34) | written before M6.4 by `lib/admin-pool/runs-server.ts`; now nothing |
| `sellerYearTotals/{fy}_{sellerId}` | **Server-only.** `{ fy, sellerId, deliveredSalesPaise, deliveredOrders, updatedAt }`: a seller's delivered sales in one financial year (SI-31, M6.4); `demoSeed: true` only on the dev QA year | `lib/delivery-stats-server.ts`; the backfill; `scripts/migrate/m64-qa-fy-seed.mjs` (dev demo year) |
| `chainSalesInputs/state` | **Server-only.** `{ version }`, bumped by a sponsor change and the backfill, so a stale yearly preview is refused (M6.4) | `PATCH /api/admin/users/[uid]`; `lib/delivery-stats-server.ts`; the backfill |
| `adminPoolYears/{fy}` | **Server-only.** One financial year's pool: `draft` (net profit, version, preview) → `approved` (the full snapshot: settings, chain sales, bands, every share, what the company keeps) or `closed` (without paying, with a reason); locked once approved or closed (SI-32, M6.4) | `lib/admin-pool/years-server.ts` |
| `rewardProgress`, `rewardUnlocks`, `rewardTransactions`, `settings/rewards` | **Removed in M6.3.** The M5 units-sold rewards. Nothing reads or writes them; old dev data is left unused (section 6H) | — |
| `settings/delivery` | `{ autoConfirmDays, updatedAt, updatedBy }` — 1–30 (v0.5.1; was 0–30), default 7 when missing (section 4.4) | `app/api/admin/delivery-config/route.ts`, through `writeLoggedSettings` (logged, SI-25, v0.5.3) |
| `refunds/{refund_orderId}` | **Server-only.** One record per refunded order, deterministic ID (section 4.3) | `app/api/admin/orders/refund/route.ts` |
| `catalogueStats/current` | **Server-only.** The catalogue statistics cache `{ computedAt, products: { [productId]: { unitsSold30d, repeatBuyers90d } } }` — counts only (SI-20), reused for 6 hours (M6.2, section 6G) | `lib/catalogue/stats-server.ts` |
| `settings/intro` | The intro `{ enabled, title, body, video: { url, posterUrl? } \| null, buttonLabel, updatedAt }` — no editor uid (M6.2, plan §2A) | `app/api/admin/intro/route.ts` |
| `introSeen/{uid}` | **Server-only.** `{ seenAt }`: the member has seen the intro; never reset (M6.2) | `app/api/me/intro-seen/route.ts` |
| `productCosts/{productId}` | **Server-only** (catch-all deny). `{ sizes: { [sizeId]: basePricePaise }, updatedAt, updatedBy }`: each size's private base price (SI-35, v0.7.0); read by checkout and the superadmin's base-prices route | `POST /api/admin/products`, `PATCH /api/admin/products/[id]` (the superadmin sets; a removed size's entry is dropped) |
| `orderCommissionBases/{orderId}` | **Server-only** (catch-all deny). `{ orderId, purchaseId, commissionBasePaise, lines: [{ productId, sizeId, basePricePaiseSnapshot, packSize, qty, gstBp, lineBasePaise }], createdAt }`: the order's commission base from the base prices (SI-29, SI-35, v0.7.0); read by verify | `POST /api/checkout/init` |

`firestore.rules` denies every client read and write on `bankAccounts` and `refunds`, including the owner's, and its
catch-all denies `catalogueStats` and `introSeen` (M6.2 changed no Firestore rule) and every
M6.3 collection (M6.3 removed the `rewardProgress` and `rewardTransactions` blocks and added no
rule) — see "Settings and bank details" above. `wallets`, `walletTransactions`, `commissions`,
`payouts` and the M6.3 collections are all backend-driven; a client can never spoof them.

**Deterministic IDs** are used wherever a repeat must be a no-op rather than a duplicate:
`productListings/{productId}_{sellerId}`, `payouts/req_{idempotencyKey}`,
`refunds/refund_{orderId}`, `deliveryStats/order_{orderId}`, `rankUnlocks/{uid}_{stepId}`,
`rankRewards/{uid}_{stepId}`, `adminPoolRuns/{yyyy-mm}`, and the `comm_...` / `wallet_txn_...`
ledger IDs (`wallet_txn_rank_{uid}_{stepId}`, `wallet_txn_adminpool_{yyyy-mm}_{uid}` in M6.3).
M6.4 adds `sellerYearTotals/{fy}_{sellerId}`, `adminPoolYears/{fy}`, `chainSalesInputs/state` and
`wallet_txn_adminpool_{fy}_{uid}`. v0.7.0 adds `productCosts/{productId}` and
`orderCommissionBases/{orderId}`.

### Catalogue prices in paise and the migration script (M5.2, P6)

Prices are integer paise everywhere (SI-13). Every reader goes through `productPricePaise(p)`
(`lib/catalogue-price.ts`), which returns a valid `pricePaise` or `null` (a product with no price is
not sellable); the admin form parses the typed rupees **from the string** with `rupeesToPaiseExact`,
so `"10.10"` is exactly 1010 with no float multiplication; `formatCataloguePaise` shows "₹3,000" or
"₹10.10". This fixed F7: three client screens used to compute `price * 100` unrounded (`19.99 * 100 =
1998.9999999999998`) and could flag a false "price changed".

`scripts/migrate/prices-to-paise.mjs` (`npm run migrate:prices`) moved the data in three steps:

- **What it does:** writes `pricePaise = Math.round(price × 100)` where it is missing or wrong, listing
  every product with a ROUNDED flag and an action; `--drop-legacy` deletes `price` only where
  `pricePaise` already equals it. **Dry run by default**; `--apply` writes, one transaction per
  product, and a second run is a no-op.
- **Environment guard:** the Firestore emulator with a `demo-` project, or the dev project only with
  `--project swaraj-agrotech --i-understand-dev`, no emulator host, and the owner's own credentials
  from `node --env-file=.env.local` (it never reads an env file or key itself, and never falls back
  to ambient credentials). Anything else is refused with exit 2. **There is no production path.**
- **Dev is fully migrated:** B3 (2026-09-29) wrote `pricePaise` on both dev products; B7
  (2026-09-30) deployed the step-3 rules and dropped `price` from both. Re-runs report
  `skip-already-correct` / `skip-no-price` with no writes.

The script stays in the repository for M7's data setup, where any real catalogue will need the same
dry-run-first treatment.

---

## 9A. Decisions and standing constraints

Folded in from the former `docs/IMPLEMENTATION_PLAN.md`, which this file replaces.

- **Authentication Freeze.** The Email/Password sign-in is complete and known-good, and is
  **frozen**: `components/AuthProvider.tsx`, `app/login/**`, `app/forgot-password/**`,
  `app/invite/[token]/**` and `lib/firebase.ts` are not edited, including for cosmetic work such
  as the design-token pass. **Two approved exceptions, both in M6.1:**
  - **B7a:** the owner had the phone login removed from `app/login/page.tsx`. It never reached a
    user's account, because sign-up creates email/password accounts and stores the phone only as a
    profile field. Login is email only.
  - **B7a-2 (D80):** the owner had the "Phone" tab removed from `app/forgot-password/page.tsx`,
    with its mock code step, which accepted a fixed code and reset nothing. Password reset is by
    email only, and the email reset flow is unchanged.

  The sign-up phone field stays (M6.2 WhatsApp needs it). The email is the sign-in identity, so
  `/settings` shows email and phone read-only and `PATCH /api/me/profile` writes nothing but
  `name`.
- **Financial principle.** Clients never directly control commissions, wallet balances or payouts.
  Every financial mutation happens server-side, in a transaction, through the Admin SDK. The
  browser performs no money arithmetic.
- **C2C model.** The global catalogue is maintained by Admin and Superadmin. Clients create
  `productListings` to sell those global products to other clients. A buyer cannot forge a seller's
  identity; they must buy through an authorised listing.
- **Sponsors.** Only a Superadmin may change a user's sponsor (SI-4, SI-5), and since v0.5.3 only
  through `PATCH /api/admin/users/[uid]`; the rules deny every client-SDK update of a user
  document. Admins and clients cannot.
- **Prefer built-in tools.** No new dependency without a clear reason. M5.1c, M5.2, M6.1, M6.2,
  M6.3, v0.5.1, v0.5.2, v0.5.3 and M6.4 added none (M6.2 resizes images with the browser's Canvas and uses the Firebase SDKs already
  in the project).
- **Security first, and server-authoritative.** `firestore.rules` protects the client SDK, but the
  Admin SDK bypasses rules entirely, so every invariant that matters is enforced in the route —
  see "Server-side invariants" (SI-1 ... SI-35).

---

## 9B. Design system

**Tokens (`styles/globals.css`).** Tailwind v4, configured in CSS with `@theme` — there is no
`tailwind.config.ts`. Everything references a token; nothing hard-codes a value.

| Group | Tokens |
|---|---|
| Colour, per theme | `--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--text-secondary`, `--text-muted`, `--primary`, `--primary-hover`, `--primary-fg`, `--primary-soft`, `--gold`, `--gold-soft`, `--success`, `--warning`, `--danger`, `--danger-fg`, `--danger-hover`, `--scrim`, `--glow`, the `--glass-*` set, `--scrollbar-thumb`, `--scrollbar-thumb-hover` |
| Type scale | `--text-xs` ... `--text-4xl`, plus the semantic `--text-display`, `--text-money`, `--text-title`, `--text-body`, `--text-label`, `--text-meta`, each with its own line-height and, where it matters, weight and letter-spacing |
| Radius | `--radius-xs` (4px), `--radius-sm` (8), `--radius-md` (11), `--radius-lg` (14), `--radius-xl` (18) |
| Shadow | `--shadow-sm` |
| Focus rings | `--shadow-focus`, `--shadow-focus-ring`, `--shadow-focus-soft`, `--shadow-focus-danger`, `--shadow-focus-ring-danger` |
| Motion | `--duration-fast`, `--duration-base`, `--duration-slow`, `--ease-out` |

A semantic type token sets weight and line-height through `var(--tw-font-weight, ...)` and
`var(--tw-leading, ...)`, so an explicit `font-*`, `leading-*` or `tracking-*` utility on the same
element overrides it regardless of source order.

**Buttons.** `components/ui/buttonStyles.ts` exports `buttonClasses({ variant, size, disabled,
loading, className })` and is the **single source** of button classes. `Button` and `LinkButton` both
render exactly what it returns, so they cannot drift apart again.

**Tables (v0.5.2).** `components/ui/Table.tsx` maps `align` to literal classes (`text-left`,
`text-right`, `text-center` on `Th`; their `@sm:` forms on `Td`), because Tailwind only generates
classes written out in the source; never build a class name from a template. Money, count and
number columns pass `align="right"` on both `Th` and `Td`; everything else is left-aligned, and
Actions columns sit at the right. Desktop cells are vertically centred. `tests/v052.table-align.test.ts`
guards it.

**Menus (v0.5.2).** `components/ui/Menu.tsx` is the shared menu button: `aria-haspopup="menu"`,
`aria-expanded` and `aria-controls` on the trigger, `role="menu"` / `role="menuitem"` on the
list. Opening focuses the first enabled item; ArrowDown / ArrowUp wrap and skip disabled items,
Home / End jump to the ends (`lib/ui/menu-logic.ts`), Enter and Space activate natively, Escape
closes and returns focus to the trigger, Tab closes and moves on. A click outside, a scroll or a
resize closes it. It renders in a portal with fixed positioning from the trigger's rectangle (so a
table's overflow container can't clip it), right-aligned to the trigger and opening upwards when
there's no room below. Items are default, danger or disabled; surface, border, radius, shadow
(`--glass-shadow`), spacing and type are tokens. Motion: a 150 ms Framer Motion fade and slight
scale, none under reduced motion.

**Theming.** `color-scheme: light` on `:root, .theme-light` and `color-scheme: dark` on `.dark,
.theme-dark` make native controls — scrollbars, `select` internals, autofill, date pickers — follow
the active theme. The `.sw-scroll` component class gives the scrolling containers a thin,
token-coloured scrollbar using only the standard `scrollbar-width` and `scrollbar-color`
properties; there is no vendor scrollbar pseudo-element rule anywhere.

**Animation.** The only keyframes that exist are `sw-spin`, `sw-shimmer`, `sw-toast-in`,
`sw-fade-in` and `sw-dialog-in`. `animate-[sw-NAME_...]` with any other name silently does nothing,
which is why it is guarded. Loading placeholders use the `Skeleton` component, not a pulse.

**Guards.** Two tests hold this in place:

- `tests/m51c.tokens.test.ts` — `Button`/`LinkButton` parity; no hard-coded pixel class, no
  `text-white` and no raw `rgba()`/hex anywhere in `components/ui/**`, `components/layout/**`,
  `components/*.tsx` or `app/(workspace)/**`; the tokens are defined in both theme blocks;
  `.sw-scroll` uses only tokens.
- `tests/m51c.css-keyframes.test.ts` — every `animate-[sw-*]` name used has matching `@keyframes`.

**The only hard-coded pixel values left** are in the frozen auth pages (118, under the
Authentication Freeze) and the dev-only `app/styleguide/**` (39). Both are excluded from the guard
by design and are listed in `audit/M5.1c_PROGRESS.md`.

**`docs/design-reference/`** holds the original static HTML specimens the component kit was built
from. They are reference material, not built or served.

---

## 10. Roadmap (7 Milestones)

- **M1 — Core Architecture & Marketplace Foundation** ✅ COMPLETE
  - Data models, security rules, C2C multi-seller cart foundation, sponsor integrity.
- **M1.1 — Security & Data Integrity Hardening** ✅ COMPLETE
  - Financial collection lockdown, deterministic listing IDs, sponsor protection.
- **M2 — Marketplace & Product Selling** ✅ COMPLETE
  - Seller listings, catalog, multi-seller cart UI, seller grouping, checkout preparation.
  - *Note: M2 provides the marketplace frontend, multi-seller cart, and checkout preparation structures. Authoritative payment, Purchase creation, seller-order creation and financial state transitions are implemented in M3.*
- **M3 — Payments & Order Lifecycle** ✅ COMPLETE
  - Trusted server-side checkout, authoritative Purchase/Order creation, mock/test payment flow,
    seller order lifecycle and safe cancellation of unpaid orders. M3 had no refunds; M5.2 added
    superadmin refunds before delivery (section 4.3). Real Razorpay verification and production
    webhooks are M7.
- **M4 — Commission Engine** ✅ COMPLETE
  - Server-side integer-paise calculation, 1-5 person configurable splits, short chains, idempotent
    lifecycle and delivery-triggered release. M4 wrote no reversals; since M5.2 a refund before
    delivery writes `CommissionRecord.status = "reversed"` (section 4.3).
- **M5 — Wallet, Payouts & Rewards** ✅ COMPLETE
  - Ledger, withdrawals, Superadmin approvals, unit-based rewards (replaced by ranks in M6.3).
- **M5.1a — Security & Data Integrity Hardening** ✅ COMPLETE
  - Invite-role allowlist, sponsor validation and cycle prevention, role allowlist,
    fail-closed suspension, Superadmin-only payout authority, fail-closed commission config.
- **M5.1b — Role Workspaces, Navigation & Settings** ✅ COMPLETE
  - Route group with one shell and one guard per workspace, role landing, data-driven
    navigation, admin overview, `/settings` with server-only bank details, payout bank
    requirement and masked snapshot, committed emulator fixtures.
- **M5.1c — Cleanup, Robustness & Docs Consolidation** ✅ COMPLETE (`v0.3.4`)
  - Line endings, dead code, lint to zero, self-purchase refused, payout idempotency keys validated
    and owned, non-dismissible mutation dialogs, design tokens and the shared button helper, native
    control theming, the cart updating in place, and this documentation consolidation.
- **M5.2 — Order Integrity** ✅ COMPLETE (`v0.3.5`; owner short QA passed on dev, 2026-10-01)
  - P4 delivery confirmation (buyer, admin or auto-confirm; never the seller), P5 refunds before
    delivery with commission reversal (mock), P6 catalogue prices in integer paise with the dev data
    migrated, I-25 (recover route removed), I-39 (whole-number percentages) and D22 (typed test
    mocks). See sections 4.3, 4.4, 6E and 9.
- **M6.1 — Reports & Analytics** ✅ COMPLETE (`v0.4.0`; owner QA passed on dev, 2026-10-03)
  - Admin and client reports (one section per request, IST, CSV and print, team privacy), I-42
    pagination for every admin list with server-side search and filters, release-due fallback
    paging, client invites, and phone login removed. See section 6F.
- **M6.2 — Client change requests, Part 1** ✅ COMPLETE (`v0.4.1`; patch `v0.4.2`, tagged locally)
  - CR-1 product photo field (paste a link; upload behind a switch, off in `v0.4.1`), CR-2 the
    `/store/catalogue` page with recommendation rows, CR-3 a one-screen video intro shown once to
    every member, with its superadmin editor. See section 6G.
- **M6.3 — Client change requests, Part 2: ranks and the Special admin pool** ✅ COMPLETE
  (`v0.5.0`, tagged locally, not pushed; final owner QA passed on dev, 2026-10-16)
  - Ranks replace the units-sold rewards (team counts at every depth, superadmin steps paying money
    or a gift once, an approval queue); the monthly Special admin profit pool (6–8%, equal shares,
    approval); the delivery statistics and their backfill; `creditWalletEntry`; the money-settings
    change log. The 18% chain is unchanged. See sections 5 and 6H.
- **v0.5.1 — security and money-path fixes** (merged and tagged locally, not pushed)
  - One invite per account, whole-number checkout quantities, no revival of a cancelled order at
    payment, no self-release of earned commission, suspended admins powerless in the rules,
    validated address edits, and verify's error handling. See section 6I.
- **v0.5.2 — tidy tables, the Users table, who joined** (merged and tagged locally, not pushed)
  - The shared Table alignment fix for every table, the Users table redesign with one Manage menu,
    the shared `Menu` component, and invite rows that name who joined while they're still in your
    team. See sections 6F, 6J and 9B.
- **v0.5.3 — security and correctness patch** (merged and tagged locally, not pushed)
  - No sponsor change from the browser, an admin who buys acts as the buyer, sign-up bound to the
    signed-in email with length limits, active sponsors only, superadmin suspensions, input checks
    and generic errors, SI-7 in checkout and the rank refresh, a pool too small to share refused,
    and commission and delivery settings logged. See section 6K.
- **M6.4 — roles, GST, sizes and packs, the yearly pool, leaderboards** ✅ COMPLETE (`v0.6.0`,
  merged as `6326b42` and tagged locally, not pushed; final owner QA passed on dev, 2026-10-26)
  - Three role sets; GST per product and commission on the price without GST; unit sizes and seller
    packs; the yearly Special admin pool with five bands on chain sales; the Rank page split and
    the leaderboards. See section 6L.
  - Out of scope, for the next intern: the two 2% parts of the commission split and the profit
    calculation (`docs/HANDOVER.md`).
- **v0.7.0 — a base price per size** ✅ COMPLETE (`v0.7.0`, merged as `091d3a6` and tagged
  locally, not pushed; owner QA passed on dev, 2026-10-28)
  - Each size has a private base price set by the superadmin; commission on the base price minus
    GST; a size without one can't be sold; a 12% GST quick pick. See section 6M.
- **v1.1 — after launch** (planned)
  - WhatsApp notifications with send-time consent, a buyer "request refund" flow, the AI crop
    scanner (a third-party service), and WhatsApp share for invites (moved out of M6, section 7).
- **M7 — Production, Mobile Apps & Final Polish**
  - E2E testing, responsive polish, Flutter WebView for Android/iOS.
  - **First milestone permitted to touch production.** Create the viewer-only service account,
    re-enable the credentialled audit path, run the A1–A14 audit on real client data (blockers:
    A3 status, A12 commission config, A9/A10 bad invites and illegitimate superadmins), review
    and apply approved repairs, then deploy app → rules, smoke test and re-audit. Also resolves
    the captured-payment caveat and the policy on non-client/suspended sponsors in commission
    chains.
  - From M5.2: a scheduled auto-release in place of the manual "Release now"; real Razorpay refunds
    and webhooks, with P3 reconciliation; refunds after delivery and their clawback policy.
  - From M6.2: switching uploads on (Blaze, bucket, `storage.rules` deploy — PROJECT_STATUS C3), an
    orphan clean-up script for unused images and videos, server-side catalogue search past 500
    products, reusing an intro video's token on re-register, and the contrast polish.
  - From M6.3: incremental team counting past 20,000 users; an optional server-side "approve all
    for a rank" in the rank-reward queue; the rules-test timeout note (PROJECT_STATUS).
  - From v0.5.1: the Next.js 16.4.x upgrade (the `next/og` advisory), and hiding `/styleguide` in
    production.
  - From v0.5.3: wire up or remove the unused `razorpay` package (the `follow-redirects` advisory),
    and the `sharp` and `@grpc/grpc-js` advisories with the Next.js upgrade.
  - From M6.4: deploy `firestore.rules` (X2, X3, X7) and the 29 indexes to production; run the
    M6.4 migrations on real data, dry run first (`m64-roles`, `m64-gst`, `m64-sizes`,
    `m64-pool-settings`, the extended backfill; never `m64-qa-fy-seed`); admin invites with a
    sponsor (Q16, a separate decision); incremental team counting also carries chain sales.
