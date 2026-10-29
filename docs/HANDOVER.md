# Handover guide — Swaraj Agrotech

This guide is for the next developer. It assumes you have never seen this project. Read it once,
top to bottom. It points to the longer documents when you need detail.

State at the time of writing: version `0.7.0` (a base price per size), merged into `master` and
tagged `v0.7.0` locally after the owner's QA passed. See section 8 for the exact git state.

---

## 1. What the product is

Swaraj Agrotech is a web app where people buy and sell agricultural products to each other. It is a
client-to-client marketplace with a sponsor network.

**The three roles.** Every account is exactly one of these:

- **Client** — buys products, sells products from the shared catalogue, earns commission, invites
  new members.
- **Admin + client** — everything a client does, plus day-to-day admin work: the catalogue, orders,
  users. An admin may also become a **Special admin** (see below).
- **Superadmin** — the owner's account. Changes settings, roles, sponsors and money decisions:
  payouts, rank rewards, the yearly pool. It can only be given in the Firebase console.

**The sponsor chain.** Every member joins through an invite. The person who invited them is their
sponsor. Sponsors form a tree.

**Commission.** When an order is paid **and** delivered, a commission pool is split up the seller's
sponsor chain: up to five people. This is the "18% chain". Since `v0.7.0` commission is calculated
on each size's **base price** (what the company pays, GST included) **without GST**, not on the
selling price: a ₹1,200 base at 18% GST → commission on ₹984; at an overall 20% the chain shares
₹196.80. It lands in each person's wallet. A wallet can be withdrawn to a bank account after the
superadmin approves it.

**Ranks.** A member's rank follows the number of **active members** in their whole team, at every
depth. An active member is someone whose first order was delivered. Each rank step pays money into
the wallet, or a gift, once, after the superadmin approves it. Leaderboards show where each member
stands.

**The yearly Special admin pool.** A Special admin is an active Admin + client whose **chain sales**
for the financial year reach a threshold, or who is added by hand. Chain sales are the delivered
sales of the member and everyone below them. Once a year, the superadmin enters the company's net
profit. A set percentage of it (default 10%) becomes the pool. The pool is split across five bands
by chain sales, and each band's share is split equally among its members. It is paid once and then
locked.

**Products.** Each product has a GST rate and one or more sizes (for example 100 ml and 1 l), each
with its own selling price and, since `v0.7.0`, a private base price that only the superadmin sees
and sets. A size without a base price can't be sold. A seller chooses which sizes they sell, as a
"pack of N", with stock in packs. The pack price is always the size price × N, set by the server.

---

## 2. The stack and where things live

**Stack:** Next.js 16 (App Router), React, TypeScript, Tailwind CSS v4, Framer Motion, Firebase Auth
and Firestore. All money logic runs on the server, in Next.js route handlers, with the Firebase Admin
SDK. The browser never does money arithmetic. There are no Cloud Functions.

> **Next.js 16 is not the Next.js you may know.** Read `AGENTS.md`. The bundled docs are in
> `node_modules/next/dist/docs/`.

| Path | What lives there |
|---|---|
| `app/(workspace)/` | Every signed-in page. `admin/**` is the admin workspace; `store/**`, `products`, `cart`, `checkout`, `orders`, `wallet` are the client workspace; `settings` is shared. The layout adds the shell and the guards |
| `app/api/` | The server: route handlers. `admin/**` for admins and the superadmin, `me/**` for the signed-in member's own data, `checkout`, `orders`, `payouts`, `catalogue` |
| `app/login`, `app/forgot-password`, `app/invite/[token]` | Sign-in, password reset and sign-up. **Frozen** (section 5) |
| `lib/` | Shared logic. Pure rules (no Firebase) sit beside their `*-server.ts` files. Key folders: `admin-pool/` (the yearly pool), `catalogue/` (sizes, offers, product input), `ranks/` (refresh, rewards, leaderboards), `reports/`, `users/`, `invites/` |
| `lib/server-guards.ts` | The caller checks every route uses (`loadCaller`, `requireActiveCallerInTxn`) |
| `components/` | React components. `ui/` is the design-system kit; `layout/`, `workspace/` the shell; feature folders (`catalogue/`, `ranks/`, `reports/`, …) |
| `styles/globals.css` | The design tokens (colours, type, spacing, motion) |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` | Security rules and indexes |
| `scripts/migrate/` | Data migrations (dev and emulator only) |
| `scripts/audit/` | The emulator seed and the data-audit tool |
| `tests/` | Vitest tests; `tests/helpers/` has the emulator and fake-Firestore helpers |
| `audit/` | Every milestone's plan, UX spec, progress record and changelog |
| `docs/` | `ARCHITECTURE.md` (the system), `PROJECT_STATUS.md` (state and roadmap), this file |

---

## 3. How to run it

**You need:** Node 20.9 or later (development uses Node 22), a Java JDK on your `PATH` (for the
Firestore emulator), and git.

1. Install: `npm ci`
2. **Get your own dev access.** Ask the owner to add you to the Firebase **dev** project. Then, in
   the Firebase console, make your **own** service-account key for the dev project and your own web
   app config.
3. Create **`.env.local`** in the repository root with those values. The variable names are listed
   in `README.md` → "Setup". This file is gitignored. **Never commit it, never share it, never paste
   it anywhere.** Every person uses their own key.
4. Run the app: `npm run dev`, then open <http://localhost:3000>.
5. Run the tests: `npm test`. It starts throwaway Firestore and Storage emulators through
   `npx firebase-tools@15.31.0` (pinned; nothing to install globally) and runs Vitest in two passes.
   Today: **2378 tests in 134 files**. It takes a few minutes. Keep the computer awake; a machine
   that sleeps mid-run makes emulator tests time out.
6. The other checks: `npx tsc --noEmit`, `npm run lint` (must stay at 0 errors, 0 warnings),
   `npm run build`.

**Troubleshooting.** If next dev shows 'Uncaught SyntaxError: Invalid or unexpected token' on some
pages while npm run build passes, stop the dev server, delete the .next folder (PowerShell:
`Remove-Item -Recurse -Force .next`), start it again, and clear the site's data in the browser
(DevTools → Application → Storage → Clear site data).

**Never production.** Until milestone M7, use only the emulator and the dev project. Never use
production credentials and never deploy to production. The rule is in `CLAUDE.md` and
`docs/ARCHITECTURE.md` → "Environment boundary".

---

## 4. The money rules

These are the rules that keep money correct. Every money change must follow them.

- **Money is integer paise.** ₹10.10 is `1010`. There are no float rupees anywhere.
- **Percentages are integer basis points.** 18% is `1800`; 100% is `10000`.
- **Big products use BigInt.** If a multiplication of two money-sized numbers could pass 2^53, it is
  done in BigInt and converted back only after a safe-integer check.
- **Rounding is always down (floor).** What rounding leaves over is never paid out. In the yearly
  pool, each remainder and each empty band's share is recorded as **kept by the company**.
- **Idempotent ids.** Every credit has a fixed id, such as `wallet_txn_comm_{commissionId}` or
  `wallet_txn_adminpool_FY2025-26_{uid}`. Writing it twice is a no-op, never a double payment.
- **Read before write, in one transaction.** A route re-reads the caller inside the transaction,
  then reads everything, then writes.
- **Snapshots keep the past unchanged.** An order item keeps its size, pack, price and GST rate;
  since `v0.7.0` its commission base is kept in the private `orderCommissionBases/{orderId}`. A
  rank unlock keeps its step. An approved year keeps every figure.
- **The commission base (SI-29, amended in `v0.7.0`).** Commission is calculated on the size's
  **base price** minus the GST percentage: `floor(basePrice × packSize × qty × (10000 − gstBp) /
  10000)` (`lineCommissionBasePaise`, `lib/catalogue/base-prices.ts`). The selling price plays no
  part. Verify takes each order's base in this order: the private record (from `v0.7.0`); else the
  base on the order document (orders from M6.4 to `v0.6.0`, the selling price minus GST); else
  `amountPaise` (before M6.4). Older orders pay exactly as before.
- **Base prices are private (SI-35).** They live only in the server-only `productCosts` and
  `orderCommissionBases` collections; only an active superadmin can set them (the product routes)
  or read them (`GET /api/admin/products/[id]/base-prices`). No order, item, commission record,
  product, listing, cart or API response a buyer, seller or admin can get carries one; a size has
  only `ready`. **Known limit (accepted by the owner, 2026-10-28):** a commission recipient can
  estimate the base price from the pool amount on their commission record, the overall percentage
  and the order's GST rate; no stored field reveals it.
- **The 18% chain is unchanged.** `lib/commission-engine.ts` has not changed since before M6.4.
  The overall percentage (for example 20%) is the superadmin's setting on `/admin/commission`.

---

## 5. Protected files and invariants

Some files are **protected**: they must not change without the owner's written approval for that
exact change. They hold the money engine, the guards, and the frozen sign-in. A mistake there costs
real money or locks people out.

- **Frozen sign-in:** `components/AuthProvider.tsx`, `app/login/**`, `app/forgot-password/**`,
  `app/invite/[token]/**`, `lib/firebase.ts`.
- **Guards, engine and money:** `lib/server-guards.ts`, `lib/commission-engine.ts`,
  `lib/commission-server.ts`, `lib/money.ts`, `lib/order-transitions.ts`, `lib/delivery-server.ts`,
  `lib/wallet-server.ts`, `lib/delivery-config.ts`, `lib/types.ts`, `firestore.rules`,
  `storage.rules`, and every route under `app/api/checkout`, `app/api/orders`, `app/api/payouts`,
  `app/api/admin/payouts`, `app/api/admin/orders`.

The current list, and which ones M6.4 changed by approved exception, is in `docs/ARCHITECTURE.md`
section 6L; `v0.7.0` changed checkout init, checkout verify, `lib/commission-server.ts` and
`lib/types.ts` by approved exception (section 6M).

**Invariants.** The Admin SDK bypasses `firestore.rules`, so every rule that matters is enforced in
the route. They are numbered **SI-1 to SI-35** in `docs/ARCHITECTURE.md` → "Server-side
invariants". Read that table before you touch a route.

---

## 6. How work has been done

The owner decides scope. Work goes in this order:

1. **A plan** in `audit/` (for example `audit/M6.4_PLAN.md`): the decisions, an inventory of the
   code, the design, the invariants, the protected-file exceptions, the batches and the tests. The
   owner answers its open questions.
2. **A UX spec** for any screen. **No UI code before the owner approves it.**
3. **Batches.** Each batch is small. At the end of each:
   - a self-review;
   - **one tooling run**: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`;
   - a commit with `git commit --only <exact paths>`;
   - a record in the progress file (`audit/M6.4_PROGRESS.md`): files, tests, tooling, deviations;
   - a **review archive**, built with `git archive` from a committed tree, written **outside** the
     repository, and checked with **(a)–(e)** (`audit/M6_PLAN.md` §0 item 6): (a) no `.env`, key,
     `node_modules`, `.next`, log or archive inside; (b) no CR bytes; (c) every tracked file is in
     it; (d) the commit id matches, plus the batch's own checks; (e) size and sha256.
4. The owner reviews the archive and accepts the batch.
5. Changes to existing tests are allowed only where the plan pre-approves them. Anything else:
   stop and ask.
6. **No `git push` of any kind without the owner.** Dev data steps are owner-approved, one by one.

---

## 7. The dev data

The dev project is `swaraj-agrotech`. It holds a handful of demo users, products and orders.

**Migration scripts** (`scripts/migrate/`). Each is a dry run by default; `--apply` writes; a second
run changes nothing. Each refuses anything but the emulator (a `demo-` project) or the dev project
with `--project swaraj-agrotech --i-understand-dev`. They never read an env file themselves; Node
loads your credentials:
`node --env-file=.env.local scripts/migrate/<script> --project swaraj-agrotech --i-understand-dev`

| Script | What it did | State on dev |
|---|---|---|
| `prices-to-paise.mjs` | Prices to integer paise (M5.2) | applied |
| `backfill-delivery-stats.mjs` | Delivery statistics for old orders (M6.3); since M6.4 also the financial year and the year totals | applied (9 orders) |
| `m64-roles.mjs` | `["admin"]` → `["admin","client"]` | applied (1 user) |
| `m64-gst.mjs` | GST 0% on products without a rate | applied (4 products) |
| `m64-sizes.mjs` | Products → one "Standard" size; listings → a Standard offer, pack of 1; cart lines → Standard | applied |
| `m64-pool-settings.mjs` | Pool settings → the yearly shape | applied |
| `m64-qa-fy-seed.mjs` | **Demo data for QA only** (below) | applied with `--two-accounts` |

**The FY 2025–26 demo seed.** Dev has no completed financial year with real sales until 1 April
2027. So `m64-qa-fy-seed.mjs --two-accounts` wrote demo year totals for FY 2025–26 for the two
Admin + client accounts (one in band 1, one in band 5). Those documents are marked
`demoSeed: true`. `m64-qa-fy-seed.mjs --two-accounts --remove` deletes exactly them. If the owner
approves FY 2025–26 during QA, the wallet credits it pays are real dev records and **stay**; only the
demo totals can be removed. Never run this script outside dev.

The latest dry run of every script, and the full detail of each run, are in
`audit/M6.4_PROGRESS.md`.

**Base prices (`v0.7.0`).** Every product on dev was saved before `v0.7.0`, so none of its sizes
has a base price: nothing can be bought, buyers see no unit to select, sellers see each size as
"Not on sale yet", and the products table shows "{n} waiting for a base price". The superadmin
enters a base price for every size on `/admin/products` (Edit). There is no migration script: the
values are the company's costs and only the owner knows them.

---

## 8. Git state

- **Remote:** `origin` (GitHub). `origin/master` is at `7883664` (just after `v0.4.0`). **Nothing
  since then is pushed,** and no tag is pushed. The owner decides when to push.
- **`master`** (local) holds `v0.7.0`: `v0.7.0-base-price` merged `--no-ff` as `091d3a6`, plus
  the merge-and-tag record commit on top (before it: `v0.6.0`, M6.4 merged as `6326b42`). It is
  ahead of `origin/master` and not pushed.
- **`v0.7.0-base-price`** and **`m6.4`** are kept as history (merged). Record:
  `audit/v0.7.0_PROGRESS.md`.
- **Tags** (local): `v0.3.3` … `v0.5.3`, `v0.6.0` on the merge commit `6326b42`, and `v0.7.0` on
  the merge commit `091d3a6`.
- **Older branches** (`m5.1b` … `m6.3`, `m6.4`, `v0.5.1-fixes`, `v0.5.2-ui`, `v0.5.3-fixes`,
  `m6.2.1`, `polish/canonical-classes`) are kept as history. Each is already merged.

---

## 9. What's next

**Out of scope in M6.4, for you:**

- **The two 2% parts of the commission split.** The client's 30% is: the 18% chain, the Special
  admin pool, and two 2% parts (a client reward pool and one part still to be defined). The client
  must confirm both first. Where they would attach:
  - A pool paid out periodically (like the Special admin pool): copy the yearly pool's pattern —
    settings in `moneySettings` (`lib/money-settings-server.ts`; the names are in
    `MoneySettingName` in `lib/types.ts`), a run collection like `adminPoolYears`
    (`lib/admin-pool/years-server.ts`), pure maths like `yearPoolMaths` (`lib/admin-pool/config.ts`),
    and credits through `creditWalletEntry` (`lib/wallet-server.ts`). A new wallet type means
    changing `WalletTransaction.type` (`lib/types.ts`), `creditWalletEntry`'s allowed types, the
    reports' `WALLET_TYPES` (`lib/reports/metrics.ts`) and the wallet page's labels. `lib/types.ts`
    and `lib/wallet-server.ts` are protected: ask first.
  - A part taken from each order: it would attach where the commission pool is generated,
    `generatePendingCommissionsForOrders` in `lib/commission-server.ts` (protected), with its
    percentage in `settings/commission` (`app/api/admin/commission-config`). The 18% chain in
    `lib/commission-engine.ts` must stay unchanged.
- **The profit calculation.** Today the superadmin types the year's net profit on `/admin/admin-pool`
  (`saveYearDraft` in `lib/admin-pool/years-server.ts`). A calculation needs product cost prices
  (since `v0.7.0` each size's base price is in `productCosts`, and each order's in
  `orderCommissionBases`) and an expenses entry.
  The reports (`lib/reports/`) could compute it and fill the draft.

**The open client question:** when your sponsor buys from you, should they earn commission on their
own purchase? Today they do, as part of the seller's chain.

**`v0.5.4` cleanup** (`docs/PROJECT_STATUS.md`): the `v0.5.2` diagnosis' code-quality,
accessibility and dead-code findings; the unused `isSuperadmin()` helper in `firestore.rules`;
`tests/v053.active-sponsor.test.ts`'s old sign-up line.

**M7 — production** (`docs/PROJECT_STATUS.md` → "M7"): the production Firebase project and its
deploys; real Razorpay, including refunds after a payment is captured; the Next.js upgrade; hiding
`/styleguide` in production; wiring up or removing the unused `razorpay` package; the open npm
advisories; the test timeouts; the M6.4 migrations on real data.

---

## 10. Where to start reading

1. `CLAUDE.md` and `AGENTS.md` — the environment rule and the Next.js warning.
2. `README.md` — setup and scripts.
3. This file.
4. `docs/ARCHITECTURE.md` — sections 1–5 (the product and money), "Server-side invariants", 6L
   (M6.4), 9 (the data model).
5. `docs/PROJECT_STATUS.md` — "Where we are", the roadmap and "How we work".
6. `audit/M6.4_PLAN.md` and `audit/M6.4_PROGRESS.md` — how the latest milestone was planned and
   built.
7. Then the code: `lib/server-guards.ts`, `app/api/checkout/init/route.ts`,
   `lib/commission-server.ts`, `lib/admin-pool/years-server.ts`, and their tests in `tests/`.
