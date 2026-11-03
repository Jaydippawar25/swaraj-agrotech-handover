# Project Status

**Swaraj Agrotech** — a client-to-client marketplace with multi-level commission, wallet, payouts,
team ranks with leaderboards, GST, unit sizes and packs, and a yearly Special admin profit pool. Architecture and data model:
`docs/ARCHITECTURE.md`.

> **Never production before M7.** M1–M6 run against the Firestore emulator and the dev/demo
> Firebase project only. No production credentials, no production deploys, no audit of real client
> data. Every `v0.x.y` tag is a development/demo checkpoint, not a release. The full rule is in
> `docs/ARCHITECTURE.md` → "Environment boundary (M1–M6 vs M7)" and in `CLAUDE.md`.

---

## Where we are

### The `v0.8.0` record (Crop Scanner — own model)

**`v0.8.0` — on-device AI Crop Scanner using an in-browser quantized neural network model (`crop-v1` via TensorFlow.js), complete and ready locally** (development/demo checkpoint).
Built on the branch `scanner`. Plan `audit/SCANNER_PLAN.md` (D1–D10 approved), UX specification `audit/SCANNER_UX.md`, progress log `audit/SCANNER_PROGRESS.md`, architecture §7 and new invariant SI-36.

- **Zero data leakage (SI-36):** Leaf photos are processed entirely inside browser memory using `@tensorflow/tfjs`. Photos never leave the client device (no Firebase Storage uploads, no base64 payloads to Firestore, zero server-side image processing).
- **On-device inference pipeline:** Pure preprocessing in `lib/scanner/preprocess.ts` (center-crop, 224×224 resize, and `[-1, 1]` normalization matching MobileNetV2 `preprocess_input`) and cached inference in `lib/scanner/infer.ts` within `tf.tidy`.
- **Agronomic safety:** 14 supported crops (38 condition classes + 1 `unknown` negative class). Predictions below superadmin threshold (`minConfidenceBp`, default 7000 bp / 70.00%) or classified as `unknown` fail closed to "Not sure — contact an expert".
- **Bilingual remedies:** English and Marathi (मराठी) condition names and actionable treatment advice.
- **Strict commercial isolation:** Mapped catalogue products expose only active products at standard selling prices. No base prices or costs ever reach the scanner (SI-35 & SI-36).
- **Administration & audit:** Superadmin control at `/admin/scanner` with kill-switch, confidence threshold slider, condition/product mapping, and audit logging to `moneySettingsLog` (SI-25).
- **Protected file exception (D10):** Explicit deny-all client blocks in `firestore.rules` for `scannerConditions` and `cropScans`.

| | `0.7.0` | `0.8.0` |
|---|---|---|
| Tests | 2378 in 134 files | **2413 in 138 files** (35 scanner unit tests across 4 test suites + workspace tests) |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` / `npm run build` | clean / passes | clean / passes (80/80 routes) |
| Firestore rules / composite indexes | unchanged / 29 | **D10 additive deny-all** / 29 |
| npm dependencies | none added | **`@tensorflow/tfjs`** (single runtime package) |

### The `v0.7.0` record

**`v0.7.0` — a base price per size; commission on the base price minus GST; base prices private;
a 12% GST quick pick: complete, merged and tagged locally** (a development/demo checkpoint).
Built on the branch `v0.7.0-base-price` (from `master` at `f03d06f`; kept) and merged `--no-ff`
into `master` as `091d3a6`, tagged `v0.7.0`. The owner verified the archive and the owner's QA on
dev passed all 8 checks (2026-10-28). **Nothing is pushed:** `origin/master` is still `7883664`.
Owner approval of 2026-10-28 (option a) and the S1 decisions; record
`audit/v0.7.0_PROGRESS.md`, changelog `audit/v0.7.0_CHANGELOG.md`, design `docs/ARCHITECTURE.md`
section 6M (SI-29 amended, SI-35 new).

- **The money rule:** commission on each size's base price (what the company pays, GST included)
  minus the GST percentage, floored: ₹1,200 at 18% → ₹984; at an overall 20% the chain shares
  ₹196.80 by the existing distributions. The selling price no longer affects commission. Orders
  placed before `v0.7.0` keep their commission.
- **Private:** base prices live only in the server-only `productCosts` and `orderCommissionBases`;
  only the superadmin sets and reads them. Known limit (accepted): a commission recipient can
  estimate the base price from the pool amount, the overall percentage and the GST rate.
- **A size without a base price can't be sold.** Every product on dev predates `v0.7.0`, so the
  superadmin must enter base prices on `/admin/products` before anything can be bought on dev.
- **Protected files by approved exception:** checkout init, checkout verify,
  `lib/commission-server.ts`, `lib/types.ts`. `firestore.rules` and `lib/commission-engine.ts`
  are byte-identical.

| | `0.6.0` | `0.7.0` |
|---|---|---|
| Tests | 2300 in 130 files | **2378 in 134 files** — two passes: 2372 in 133, then the cross-service storage rules, 6 in 1 |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` / `npm run build` | clean / passes | clean / passes |
| Firestore rules / composite indexes | three exceptions / 29 | **unchanged** / 29 |
| npm dependencies | none added | **none added** |

### The `v0.6.0` record (M6.4)

**`v0.6.0` (M6.4) — roles, GST, unit sizes and packs, the yearly Special admin pool with bands,
the rank split and leaderboards: complete, merged and tagged locally** (a development/demo
checkpoint). Built on the branch `m6.4` (from `master` at `cde352a`, the `v0.5.3` merge-and-tag
record; kept) and merged `--no-ff` into `master` as `6326b42`, tagged `v0.6.0`. The owner verified
every batch's archive and the owner's final QA on dev passed all 39 checks (2026-10-26), including
the 8 carried `v0.5.3` checks. **Nothing is pushed:** `origin/master` is still `7883664`. Plan
`audit/M6.4_PLAN.md` (Rev 2), UX `audit/M6.4_UX.md` (Rev 2), record `audit/M6.4_PROGRESS.md`
(every batch, deviations D1–D47, the regression and the final QA checklist), changelog
`audit/M6.4_CHANGELOG.md`, design `docs/ARCHITECTURE.md` section 6L. **New to the project? Start
with `docs/HANDOVER.md`.**

| Batch | What | State |
|---|---|---|
| E1 | Three role sets; admin invites create Admin + client; the roles migration | ✅ accepted |
| E2 | GST per product; commission on the price without GST (decision 1b); products written by the server | ✅ accepted |
| E3a / E3b | Unit sizes, seller packs and offers, the "Select unit" picker, packs in cart, checkout and orders | ✅ accepted |
| E4 | Chain sales per financial year, five bands, the yearly pool (preview, approve, close without paying), monthly runs read-only | ✅ accepted |
| E5 | The Rank page split (direct / further down / total) and the client and Special admin leaderboards | ✅ accepted |
| E6a | Docs, `docs/HANDOVER.md`, the regression, `0.6.0`, the final owner QA checklist | ✅ accepted; final QA: 39 of 39 passed |
| E6b | Merge `--no-ff` (`6326b42`), tag `v0.6.0`, checkpoint archive, bundle; no push | ✅ done locally |

| | `v0.5.3` | `0.6.0` |
|---|---|---|
| Tests | 1829 in 101 files | **2300 in 130 files** — two passes: 2294 in 129, then the cross-service storage rules, 6 in 1 |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` / `npm run build` | clean / passes | clean / passes |
| Firestore rules / `storage.rules` / composite indexes | — / unchanged / 25 | **three exceptions** (X2 users create roles, X3 products, X7 productListings) / unchanged / **29** (4 `teamStats` added) |
| npm dependencies | none added | **none added** |

**Dev migrations and deploys for M6.4** (all by owner-approved steps, dev project only, none to
production): see "The M6.4 migrations (dev)" below. Every one has been applied and its final dry run
reports nothing to change.

**Open client question:** when your sponsor buys from you, should they earn commission on their own
purchase? (`v0.5.3` decision 4; today they do, as part of the seller's chain.)

### The `v0.5.3` record

**`v0.5.3` — security and correctness patch from the `v0.5.2` diagnosis: complete, merged and
tagged locally** (a development/demo checkpoint). Built on the branch `v0.5.3-fixes` (from
`master` at `e761080`, the `v0.5.2` merge-and-tag record; kept) and merged `--no-ff` into `master`
as `94bc40b`, tagged `v0.5.3`. The owner verified the archive and the owner's QA on dev passed all 8
checks (2026-10-22). **Nothing is pushed:** `origin/master` is still `7883664`. Owner approval of 2026-10-22 (findings 1, 2, 3, 4, 6, 7, 8 and
9; decisions 1a, 2a, 3a and 4); record `audit/v0.5.3_PROGRESS.md`, changelog
`audit/v0.5.3_CHANGELOG.md`, design `docs/ARCHITECTURE.md` section 6K.

| # | Fix |
|---|---|
| 1 | **No sponsor changes from the browser:** the `users` update rule is `allow update: if false`; the API is the one way (SI-5) |
| 2 | **An admin who buys acts as the buyer:** seller, then buyer, then admin (SI-11) |
| 3 | **Sign-up matches the signed-in account:** the profile email equals the account's (case-insensitive); name 1–80, phone ≤ 13 |
| 4 | **Active sponsors only:** the rules at sign-up and `assertSponsorAssignable` (400 `NOT_ACTIVE`) (SI-4) |
| 5 | **Only a superadmin reverses a superadmin's suspension** (decision 3a, SI-27): `suspendedBy`/`suspendedByRole`, 403 `SUPERADMIN_SUSPENSION`, no Activate for a plain admin |
| 6 | **Input checks and generic errors** on checkout/init, orders/cancel, update-delivery and payouts/request; a cart holds up to 50 products |
| 7 | **SI-7 in checkout** (one transaction, clients only, decision 1a) **and in Update now** (the lease transaction) |
| 8 | **A pool too small to share** is refused (400 `POOL_TOO_SMALL`) |
| 9 | **Commission and delivery settings** stored cleanly and logged in `moneySettingsLog` (SI-25) |

**Accepted, not changed (decision 2a):** 5a, an invite link reveals the joined member's uid; 5b,
commission records carry seller, buyer and order total. The reasons are in `docs/ARCHITECTURE.md`
section 6K.

| | `v0.5.2` | `0.5.3` |
|---|---|---|
| Tests | 1730 in 92 files | **1829 in 101 files** — two passes: 1823 in 100, then the cross-service storage rules, 6 in 1 |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` / `npm run build` | clean / passes | clean / passes |
| Firestore rules / `storage.rules` / composite indexes | unchanged / unchanged / 25 | **three rule changes** (users update; users create twice) / unchanged / unchanged (25) |
| npm dependencies | none added | **none added** |

**Owner step for `0.5.3` (dev only):** the rules deploy to dev, done as an owner-approved step of
this patch and recorded in the progress file.

### The `v0.5.2` record

**`v0.5.2` — tidy tables, the Users table redesign, and who joined through your invite: complete,
merged and tagged locally** (a development/demo checkpoint). Built on the branch `v0.5.2-ui` (from
`master` at `62cb796`, the `v0.5.1` merge record; kept) and merged `--no-ff` into `master` as
`daf3f88`, tagged `v0.5.2`. The owner's QA on dev passed all 8 checks (2026-10-21). **Nothing is
pushed:** `origin/master` is still `7883664`. Owner approval of 2026-10-21 (UX approved in chat;
decisions 1a and 2a); record `audit/v0.5.2_PROGRESS.md`, changelog `audit/v0.5.2_CHANGELOG.md`,
design `docs/ARCHITECTURE.md` sections 6F, 6J and 9B.

| # | Change |
|---|---|
| A | **Table alignment, every table:** the shared `Table` built its alignment classes at runtime, which Tailwind never generates, so desktop cells were all right-aligned. Literal classes now; cells vertically centred |
| B | **The Users table:** Member (name over email), Roles, Rank (rank over "{n} in team"), Sponsor, Status, and one **Manage** menu per row; a card per user on a phone. The new shared `components/ui/Menu.tsx` |
| C | **Who joined through your invite:** a joined row names the member, **name only, while they're still in your team**; otherwise "Moved to another team". Never their email, phone or id. Team reports stay counts only |

| | `v0.5.1` | `0.5.2` |
|---|---|---|
| Tests | 1700 in 88 files | **1730 in 92 files** — two passes: 1724 in 91, then the cross-service storage rules, 6 in 1 |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` / `npm run build` | clean / passes | clean / passes |
| Firestore rules / `storage.rules` / composite indexes | three rule changes / — / 25 | **unchanged** / unchanged / unchanged (25) |
| npm dependencies | none added | **none added** |

No owner step on dev is needed for `0.5.2`: no rule, index or setting changed.

### The `v0.5.1` record

**`v0.5.1` — security and money-path fixes from the `v0.5.0` diagnosis: complete, merged and
tagged locally** (a development/demo checkpoint). Built on the branch `v0.5.1-fixes` (from `master`
at `c8b12ef`; kept) and merged `--no-ff` into `master` as `67c5b73`, tagged `v0.5.1`. The owner's QA
on dev passed all 7 checks (2026-10-21). **Nothing is pushed:** `origin/master` is still `7883664`.
Owner approval of 2026-10-21; record `audit/v0.5.1_PROGRESS.md`, changelog `audit/v0.5.1_CHANGELOG.md`,
design `docs/ARCHITECTURE.md` section 6I.

| # | Fix |
|---|---|
| 1 | **One invite, one account:** the users create rule requires the same write to consume the invite |
| 2 | **Whole-number checkout quantities**, 1–999 (SI-26) |
| 3 | **A cancelled order can't be revived:** verify refuses with 409 `PURCHASE_CHANGED`, writing nothing |
| 4 | **Nobody releases commission they earn:** release-due skips, update-delivery refuses (403 `CALLER_EARNS_COMMISSION`); auto-confirm is 1–30 days |
| 5 | **Suspended admins lose admin powers in the rules** (`isAdmin()` / `isSuperadmin()` require `active`) |
| 6 | **Address edits are validated** like a create |
| 7 | **Verify's error handling:** "Missing payment details"; unknown errors are generic and logged |

| | `v0.5.0` | `0.5.1` |
|---|---|---|
| Tests | 1645 in 81 files | **1700 in 88 files** — two passes: 1694 in 87, then the cross-service storage rules, 6 in 1 |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` / `npm run build` | clean / passes | clean / passes |
| Firestore rules changes | — | **three:** users create (fix 1), `isAdmin`/`isSuperadmin` (fix 5), addresses update (fix 6) |
| Composite indexes / `storage.rules` / npm dependencies | 25 / — / — | **unchanged** / unchanged / none added |

**Owner steps for `0.5.1` (dev only):** the rules deploy to dev, and a check of the stored
`autoConfirmDays`: a stored 0 is now invalid, so release-due refuses (503) until the superadmin
re-saves a value from 1 to 30 on `/admin/commission`. Both are recorded in the progress file.

### The `v0.5.0` record (M6.3)

**M6.3 complete, tagged `v0.5.0` locally** (a development/demo checkpoint). The owner's final QA on
dev passed all six checks (2026-10-16). Built on the branch `m6.3` (from `master` at `b848268`, the
`v0.4.2` checkpoint record) and merged `--no-ff` into `master` as `59b0ede`; D7b (merge, tag,
checkpoint archive, backup bundle) is complete. **Nothing is pushed** to GitHub: `origin/master` is
still `7883664`, and no tag is pushed, held by the owner.
- **Plan:** `audit/M6.3_PLAN.md`, Revision 5 (owner answers of 2026-10-14, all recommended options).
- **Implementation record**, with every deviation (DV1–DV28), the §10 regression results and the
  final owner QA checklist: `audit/M6.3_PROGRESS.md`.
- **UX spec:** `audit/M6.3_UX.md`. **Changelog:** `audit/M6.3_CHANGELOG.md`.

M6.3 is **Part 2** of the client's change requests of 2026-10-08, the money model. Of the client's
30% split, **18% is the existing five-person commission chain, unchanged**; 6–8% is the Special admin
pool below; the two 2% parts wait on the client (M6.4).

| Batch | State |
|---|---|
| **D0** Plan and progress file, §1A verified, the reward and wallet-type inventory, baseline (1451 tests in 70 files) | ✅ accepted |
| **D1** UX spec | ✅ approved (all 11 decisions as recommended) |
| **D2** Delivery statistics, the backfill, `creditWalletEntry` and the new wallet types, the settings change log | ✅ accepted |
| **D3** Rank steps, the rank refresh, unlocks, the reward queue and its APIs; two `rankRewards` indexes | ✅ accepted |
| **D4** Rank pages, queue, Users rank filter, cards, reports sections; owner: index deploy and backfill on dev | ✅ accepted; owner QA passed (9 checks) |
| **D5** Removal of the units-sold reward system | ✅ accepted; owner QA passed (4 checks) |
| **D6** The Special admin profit pool, badge, Users toggle, overview item | ✅ accepted; owner QA passed (8 checks) |
| **D7a** Docs, `0.5.0`, regression checks, changelog, final QA checklist; owner: rules deploy on dev | ✅ accepted; final owner QA passed (6 checks) |
| **D7b** Merge, tag `v0.5.0`, checkpoint archive, bundle | ✅ done locally (not pushed) |

### What M6.3 delivers

- **Ranks (replacing the units-sold rewards).**
  - An **active member** is a user whose first order was delivered. A member's team count is the
    active members at **every** level below them; suspended members still count.
  - The superadmin sets the **steps** (e.g. 25 / 50 / 100 / 250 members), each paying **money into
    the wallet** or a **gift handed over offline**, on `/admin/settings/ranks`, with a change history.
  - Counts refresh automatically when a member's rank is read and the last run is over **6 hours**
    old, or at once with **Update now**.
  - Reaching a step unlocks it **once**, never revoked, including steps added later. The reward
    waits in the **Rank rewards** queue (`/admin/rank-rewards`): approve (credits the wallet),
    mark handed over, or don't approve with a reason; bulk approve and hand-over.
  - Members see `/store/rank` and a home rank card; the Users list filters by rank; the reports'
    Rewards sections are now **Ranks** sections.
- **The Special admin profit pool** (`/admin/admin-pool`).
  - A **Special admin** is an active admin + client (not the superadmin) with lifetime delivered
    sales of at least ₹1,00,000 (a setting), or added by hand with a reason, and not removed by hand.
    It shows as a badge, and as a Users list toggle.
  - Once a month, for a **completed** month, the superadmin enters the net profit and a percentage
    within 6–8%, previews **equal shares** (the remainder stays with the company) and approves. Each
    share lands in the wallet; the month is then locked.
- **Delivery statistics.** Each delivery records the buyer as an active member and adds to the
  seller's lifetime sales, exactly once, inside the delivery transaction. A backfill script brought
  dev's existing delivered orders in.
- **One wallet-credit helper,** `creditWalletEntry`, and two new wallet types, `rank_reward` and
  `admin_pool`, labelled on the wallet page and counted by the reports.
- **Every money setting change is logged** (who, when, before, after, and a reason for hand-list
  changes).
- **Removed:** the units-sold reward system: its pages (`/store/rewards`, `/admin/settings/rewards`,
  now "page not found"), settings, route, types, report sections, two `firestore.rules` blocks, its
  delivery hook and its tests.

### Numbers at `v0.5.0`

| | `v0.4.2` (M6.3 baseline) | `v0.5.0` |
|---|---|---|
| Tests | 1451 in 70 files | **1645 in 81 files** — two passes: 1639 in 80, then the cross-service storage rules, 6 in 1 |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` | clean | clean |
| `npm run build` | passes | passes |
| Composite indexes | 23 | **25** (two on `rankRewards`) |
| Firestore rules changes | — | **two blocks removed** (`rewardProgress`, `rewardTransactions`); no rule added |
| `storage.rules` | — | unchanged |
| npm dependencies added | — | **none** |

### Owner steps done in M6.3 (dev only, none to production)

| When | What |
|---|---|
| D4 | **Indexes** deployed to dev: the two `rankRewards` composites (25 declared); no delete prompt |
| D4 | **The delivery-statistics backfill** on dev: dry run, `--apply` (9 orders counted, 9 writes), dry run again (9 `already-done`) |
| D7a (2026-10-16) | **Rules** deployed to dev: the two removed reward blocks; "Deploy complete!" |

### Known limitations (`0.5.0`)

- **Team counts and ranks can be up to 6 hours old,** until a member's rank is read after that, or
  the superadmin presses Update now.
- **The Users list filters don't combine with search:** the rank filter and the Special admins
  toggle are off while searching, and the rank filter is off while the toggle is on.
- **A pool month pays at most 200 Special admins** (one transaction); more is refused with 422.

---

## The `v0.4.1` / `v0.4.2` record (M6.2)

**M6.2 complete at `v0.4.1`** (final owner QA passed; merged `--no-ff` into `master` as `29f8337` and
tagged `v0.4.1` locally, a development/demo checkpoint). **`v0.4.2` tagged locally; not pushed**: the
catalogue sort fix from the final QA (owner QA passed), merged `--no-ff` from `m6.2.1` as `e7c8d94`.
Nothing is pushed to GitHub yet: held by the owner.
- **Baseline:** `master` at `7883664` (`v0.4.0` plus the post-release canonical-class polish merge).
- **Plan:** `audit/M6.2_PLAN.md`, Revision 6; the video intro is §2A.
- **Implementation record**, with every deviation, the §10 regression results and the owner QA
  checklist: `audit/M6.2_PROGRESS.md`.
- **UX spec:** `audit/M6.2_UX.md`. **Changelog:** `audit/M6.2_CHANGELOG.md`.

M6.2 is **Part 1** of the client's change requests of 2026-10-08: three small, independent
features. **Part 2**, the money model, is M6.3. The old M6.2 scope (WhatsApp, buyer refund requests,
the Crop Scanner, invite share) moved to **v1.1**, after launch.

| Batch | State |
|---|---|
| **C0** Plan, progress file, §1A verified, baseline (1265 tests in 59 files) | ✅ accepted |
| **C1** UX spec | ✅ approved with four changes |
| **C2** Image upload back end (switched off), `storage.rules`, Storage emulator, D93 | ✅ accepted |
| **C3** Switch uploads on (Blaze, bucket, rules deploy, live QA) | **deferred** (below) |
| **C4** Image field on the product form; the D5 fix | ✅ accepted; owner QA passed |
| **C5** `/store/catalogue`, the stats API, Add listing → catalogue | ✅ accepted; owner QA passed |
| **C6** Slide intro and editor | ✅ accepted; superseded in part by C6b |
| **C6b** Video intro (plan §2A) | ✅ accepted; owner QA passed |
| **C7a** Docs, `0.4.1`, regression checks, changelog | ✅ accepted; final owner QA passed |
| **C7b** Merge, tag `v0.4.1`, checkpoint archive, bundle | ✅ done locally (not pushed) |
| **`v0.4.2`** The catalogue sort hides the rows; the all-ties note (owner-reported in the final QA) | ✅ built on `m6.2.1`; owner QA passed; tagged locally |

### What M6.2 delivers

- **A product photo field (CR-1).** The admin product form takes a pasted image link, with a live
  preview and a gentle warning when the link doesn't load.
  - Uploading from the device is built and tested on the Storage emulator, but **switched off in
    `v0.4.1`**: no upload control renders, and the upload routes answer 503.
  - When switched on: the photo is resized in the browser, the server checks its bytes, and a
    replaced photo is deleted only after Save.
- **The catalogue (CR-2).** `/store/catalogue` replaces the "Add listing" dialog.
  - Recommendation rows: Best sellers, Most reordered, New arrivals; each shows only when 3 or more
    products qualify.
  - The grid: search, category chips, five sorts and "Not listed yet".
  - A product is added with its quantity in one step.
  - The stats are counts only, from paid orders, cached for 6 hours.
- **A video intro (CR-3, plan §2A).** One screen with a video, a title, text and a button.
  - Shown once, ever, to every member, existing members included.
  - The video autoplays muted, except with reduced motion or Data Saver.
  - The superadmin edits it at `/admin/settings/intro`: paste a video link now, or upload once
    switched on.
- **Fixes:** D5 (`lib/firebase-admin.ts` accepts a missing credential, so emulator-only work starts)
  and D93 (a test timeout).

### Numbers at `v0.4.2`

| | `v0.4.0` | `v0.4.2` |
|---|---|---|
| Tests | 1265 in 59 files | **1451 in 70 files** — two passes: 1445 in 69, then the cross-service storage rules, 6 in 1 (`v0.4.1`: 1446 = 1440 + 6) |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` | clean | clean |
| `npm run build` | passes | passes |
| Composite indexes | 23 | **23** (no new index) |
| Firestore rules changes | — | **none** |
| `storage.rules` | — | **new**: deny-all plus one intro-video create rule |
| npm dependencies added | — | **none** |

### Deferred owner steps (C3): switching uploads on

Do these once a Blaze project is connected: the dev project upgraded, or the client's production
project in M7.
1. **Billing:** move the project to the Blaze plan, and set a **budget alert** (for example ₹500 a
   month) in Google Cloud Billing.
2. **Storage:** enable it, and put the real bucket name in `.env.local` as
   `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`. New projects use `<project>.firebasestorage.app`, older
   ones `<project>.appspot.com`.
3. **Rules:** deploy `storage.rules` (dev only before M7):
   `npx firebase-tools@15.31.0 deploy --only storage --project swaraj-agrotech`.
4. **The switch:** set `NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED=true`, then **rebuild**. Next.js bakes
   `NEXT_PUBLIC_*` values in at build time.
5. **Live QA on a phone:**
   - photo upload, Replace and Remove, with a rotated phone photo, the HEIC message, and the JPEG
     fallback on an older iPhone;
   - an intro video upload, then autoplay in the pop-up.
6. **The cost of video downloads (plan §2A).** With autoplay, nearly every member who sees the intro
   downloads the video: a 20 MB video shown to 1,000 members is about 20 GB. Keep it to 1–2 minutes
   at 720p (roughly 10–20 MB), and check Firebase's current download pricing.

### Known limitations (`v0.4.1`)

- **Uploads are off;** pasted image and video links work.
- **The catalogue loads the newest 500 active products** into the browser; search and filters work
  within those. A notice shows beyond 500.
- **Unused uploaded files are not cleaned up:** an image or video uploaded but never saved, or a
  replaced intro video. That is an M7 script.
- **The intro editor can lose unsaved edits on in-app navigation.** `beforeunload` covers reload and
  close only.
- **Recommendation rows need 3 or more qualifying products**, so a young platform may show only New
  arrivals, or no rows.
- **A slide intro saved before C6b doesn't show** until the superadmin saves the new form once.

---

## The `v0.4.0` record (M6.1)

**M6.1 complete, v0.4.0, owner QA passed on dev (2026-10-03).** Built on the branch `m6.1` (from
`master` at `c1d2c63`, i.e. `v0.3.5`) and merged `--no-ff` into `master` as `v0.4.0`, a
development/demo checkpoint. The owner ran all 19 QA checks by hand; all passed (the record is at the
end of `audit/M6.1_PROGRESS.md`).

Plan: `audit/M6_PLAN.md` (Revision 10; M6.1 is its first part). Implementation record, with every
deviation and the owner QA checklist: `audit/M6.1_PROGRESS.md`. Changelog:
`audit/M6.1_CHANGELOG.md`.

| Batch | State |
|---|---|
| **B0** Plan approved, progress log | ✅ done |
| **B1** Report rules (IST ranges, metrics, CSV) and the UX spec | ✅ done; UX approved |
| **B2** Admin reports API | ✅ done |
| **B3** Charts and `/admin/reports` | ✅ done |
| **B4** Owner: `/admin/reports` smoke check on dev | ✅ met |
| **B5** Client reports API and `/store/reports`; B3 polish | ✅ done |
| **B5b** Owner: B5 indexes, `/store/reports` on dev | ✅ met |
| **B6** I-42 pagination, Users search, sponsor picker, downline count, payout tabs; release-due paging | ✅ done |
| **B6b** Owner: B6 indexes, the lists on dev | ✅ met |
| **B6c** Client invites; the admin sponsor choice | ✅ done |
| **B6d** Owner: sign-up through client and admin invites on dev | ✅ met (WhatsApp share on a phone deferred to M7) |
| **B7a** D66 fix, phone login removed, docs, version `0.4.0`, regression checks, changelog, QA checklist | ✅ done (this document) |
| **B7a-2** Forgot-password phone tab removed (D80), D81 comments | ✅ done |
| **Owner QA** 19 checks on dev | ✅ passed (2026-10-03) |
| **B7b** Merge, tag `v0.4.0`, archive from the tag | ✅ done |

### What M6.1 delivers

- **Admin reports** (`/admin/reports`).
  - Sections: sales, fulfilment, products, sellers and network growth. A superadmin also gets
    commissions, payouts and reward unlocks (SI-14).
  - Each section has KPI tiles compared with the previous period, a chart, a table, **Export CSV**
    and a print view.
  - Dates are in IST, at most 366 days; failures are never shown as zeros.
- **Client reports** (`/store/reports`): the caller's own earnings, team, selling, wallet, buying
  and rewards. The team shows counts and totals only; a level with fewer than 3 members hides its
  sales.
- **Every admin list pages** (I-42): Orders, Invites, Payouts and Users, with "Load more".
  - Users search runs on the server, over everyone.
  - The sponsor picker searches on the server.
  - The downline count comes from the server.
  - Payout tabs filter on the server and show counts.
  - Release-due's fallback reads only old orders, in pages.
- **Client invites** (`/store/invites`, SI-18).
  - A client creates invite links (at most 20 open), copies, shares and revokes them.
  - People who join become their team.
  - Admins can choose the sponsor of a client invite.
- **Login is email only.** The phone OTP login, which never reached a user's account, is removed
  (owner decision; `app/login/page.tsx` only).

### Numbers at `v0.4.0`

| | `v0.3.5` | `v0.4.0` |
|---|---|---|
| Tests | 815 in 41 files | **1265 in 59 files** |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| `tsc --noEmit` | clean | clean |
| `npm run build` | passes | passes |
| Composite indexes | 12 | **23** |
| Rules changes | — | **none** |

---

## The `v0.3.5` record (M5.2)

**M5.2 complete, v0.3.5, owner short QA passed on dev (2026-10-01).** Built on the branch `m5.2`
(from `master` at `fb5a552`, i.e. `v0.3.4`) and merged `--no-ff` into `master` as `v0.3.5`. The QA
was a short run by the owner's decision: 11 of 19 checks run by hand, all passed; the other 8 are
covered by automated tests (the record is at the end of `audit/M5.2_PROGRESS.md`).

Plan: `audit/M5.2_PLAN.md` (Revision 7). Implementation record, with every deviation:
`audit/M5.2_PROGRESS.md`. Changelog: `audit/M5.2_CHANGELOG.md`.

| Batch | State |
|---|---|
| **B0** Plan approved, progress log | ✅ done |
| **B1** Whole-number commission percentages (I-39); `recover-commissions` removed (I-25) | ✅ done |
| **B2** Prices dual-read in paise (P6 step 1, fixes F7); the migration script | ✅ done |
| **B3** Owner: rules deploy and price migration on dev | ✅ done |
| **B4** Delivery confirmation (P4), release-due, auto-confirm settings; D6 paise display | ✅ done |
| **B5** Owner: the `shippedAt` index on dev | ✅ done |
| **B6** Refunds before delivery (P5) | ✅ done |
| **B7** Prices step 3 (`price` removed); owner drop-legacy on dev; typed test mocks (D22) | ✅ done |
| **B8a** Docs, version `0.3.5`, regression checks, changelog, QA checklist | ✅ done (this document) |
| **B8b** Owner QA → merge, tag `v0.3.5`, archive from the tag | ✅ done (short QA passed 2026-10-01) |

### What M5.2 delivers

- **A seller can no longer release their own commission (P4, SI-11).** The buyer confirms receipt
  ("Confirm received"), or an admin who is not the seller confirms on their behalf; the seller only
  marks shipped. A seller who is also an admin is still the seller of their own order.
- **Auto-confirm.** A shipped order the buyer never confirms becomes due `autoConfirmDays` (default
  7, `settings/delivery`, edited on `/admin/commission`) after shipping; an admin releases due
  orders with **Release now** on the overview (200 per run, idempotent, one transaction each). Orders
  shipped before M5.2 are dated by `updatedAt`. **`autoConfirmDays = 0` is for QA only** — with 0 an
  admin who is also the seller could ship and release their own order at once; restore 7 after
  testing. (Since `v0.5.1` the minimum is 1, and release-due never releases an order whose
  commission the caller earns.)
- **Refunds before delivery (P5, SI-12).** A superadmin refunds a paid, undelivered order from
  `/admin/orders` with a required reason: the order becomes **Refunded**, its commissions
  **Reversed**, stock is restored, a server-only `refunds` record is written, and the purchase's
  `refundedPaise` grows. It is a **recorded mock refund** until M7; no wallet is touched; a retry
  returns the same refund.
- **Catalogue prices are integer paise (P6, SI-13).** `products.pricePaise` is the only price; the
  rupee-float `price` is gone from the code, the data and the rules. This fixed F7: cart, checkout and
  the product page multiplied floats unrounded.
- **Exact rupees on screen (D6, D6b).** Cart, checkout, order page and `/store/commissions` show
  "₹10.10", not "₹10".
- **Whole-number commission percentages (I-39)**, enforced by the API and the admin form.
- **`POST /api/orders/recover-commissions` removed (I-25).**
- **Every test mock is typed (D22)**: no file-level `no-explicit-any` disable is left; the 14 files
  compile to byte-identical JavaScript.

### Numbers at `v0.3.5`

| | `v0.3.4` | `0.3.5` |
|---|---|---|
| Tests | 633 in 30 files | **815 in 41 files** |
| Lint errors / warnings | 0 / 0 | **0 / 0** |
| File-level `no-explicit-any` disables in tests | 14 | **0** |
| `tsc --noEmit` | clean | clean |
| `npm run build` | passes | passes |
| Composite indexes | 11 | **12** |

---

## The `v0.3.4` record (M5.1c)

**M5.1c — Cleanup, Robustness & Docs Consolidation** is **COMPLETE**, tagged **`v0.3.4`** on
2026-09-29, from the `v0.3.3` baseline. The owner's manual QA passed all 12 checks. Plan:
`audit/M5.1c_PLAN.md`; record: `audit/M5.1c_PROGRESS.md`.

| Batch | State |
|---|---|
| **B0** Line endings | ✅ done |
| **B1** Hygiene + the 404 investigation | ✅ done |
| **B2** Robustness and policy | ✅ done |
| **B3** Index delete prompt | ✅ done |
| **B4** Lint debt | ✅ done |
| **B5a** Tokens, button helper, native theming | ✅ done |
| **B5b** Cart updates in place | ✅ done |
| **B6** Docs consolidation | ✅ done (this document) |
| **B7** Close-out: version `0.3.4`, manual QA, changelog, tag | ✅ done |

### What M5.1c delivered

- **`.gitattributes` (`* text=auto eol=lf`).** The index was already LF; this fixes the working tree
  and makes `git archive` reproduce the committed bytes on any machine.
- **Dead code gone.** `fix_env.js` and the unreachable `/checkout/[productId]` route removed;
  `lib/types.ts` corrected to what the code actually writes; `design-reference/` moved to
  `docs/design-reference/`.
- **`npm test` exists** and runs the whole Vitest suite inside the Firestore emulator.
  `firebase-tools` is pinned to `15.31.0` everywhere it is invoked.
- **`uid` in `GET /api/admin/users`**, taken from the document ID, so a user document written
  without the field is still actionable in the admin UI.
- **Dialogs cannot be dismissed mid-mutation.** `Modal` gained `dismissible`; every mutation dialog
  is locked while its request is in flight. This was a money risk: dismissing the withdrawal dialog
  used to drop the idempotency key and could create a second payout.
- **Self-purchase is refused** at `POST /api/checkout/init` with `400 SELF_PURCHASE`, before any
  Firestore read or write, and your own listing is no longer offered to you.
- **Payout idempotency keys are validated and owned.** A malformed key is `400
  INVALID_IDEMPOTENCY_KEY` before any transaction starts; another user's key is `409
  IDEMPOTENCY_KEY_CONFLICT` with no writes.
- **Admin product prices accept at most two decimals** (a UI guard; M5.2 then moved prices to integer paise).
- **The recurring index delete prompt is gone.** It was a stale `products (active ASC, createdAt
  ASC)` index left on the dev project, not a tooling bug.
- **Lint is clean:** 0 errors and 0 warnings, from 84 errors and 23 warnings at `v0.3.3`. Money
  files were changed type-only and proved byte-identical in emitted JavaScript.
- **One source of button classes.** `components/ui/buttonStyles.ts` now feeds both `Button` and
  `LinkButton`, which had drifted apart.
- **134 hard-coded pixel values replaced by design tokens** across 60 files, with one new token
  (`--radius-xs`). Every visual delta is listed in the progress file.
- **Native controls follow the theme.** `color-scheme` is declared per theme and the scrolling
  containers use a thin, token-coloured scrollbar, so the dark theme no longer shows a white
  scrollbar track.
- **The cart updates in place.** Changing a quantity no longer replaces the page with a spinner or
  re-reads two documents per item; only the row being changed shows a pending state.

### Numbers at `v0.3.4`

| | `v0.3.3` | `v0.3.4` |
|---|---|---|
| Tests | 475 in 24 files | **633 in 30 files** |
| Lint errors | 84 | **0** |
| Lint warnings | 23 | **0** |
| `tsc --noEmit` | clean | clean |
| `npm run build` | passes | passes |

One of the 84 lint errors lived in `fix_env.js`, which B1 deleted, so B4 started from 83.

---

## The `v0.3.3` record

`v0.3.3` (commit `b213069`) closed **M5.1b — Role Workspaces, Navigation & Settings**. It is a
development/demo checkpoint. The owner's manual QA of it was **partial**, and this is the honest
record; the full copy is in `audit/M5.1c_PLAN.md` §2A and in the addendum at the end of
`audit/M5.1b_PROGRESS.md`.

**Passed.** The full money flow end to end (a ₹3000 sale paid ₹300 to a one-person chain, which is
correct): sale → commission → delivery → wallet credit → withdrawal → Superadmin approve and
complete. Settings: name save, and bank details add and change. An Admin+Client account created
through an invite, with the right landing page and a working workspace switch. The Overview and
Rewards pages. Mobile widths (375 and 768px) and the dark theme. A keyboard-only pass over the
sidebar, the workspace switch, the mobile "More" sheet, modals and forms. Styleguide absent from
every menu. A plain Admin sees no approve or reject buttons on payouts. The bank account number is
masked everywhere in the UI.

**The 404 discrepancy — resolved, not a bug.** The QA reported that typing a wrong-role URL showed a
404 instead of redirecting. M5.1c §4.14 investigated it on a clean `.next`: `/admin/payouts`,
`/wallet`, `/admin/commission`, `/store` and `/checkout` all return 200 in both dev and production
builds, and the owner's browser checks redirect correctly every time. The URL that does 404 is
`/admin/wallet`, which has never existed — the wallet is at `/wallet`. A 404 there is correct. No
code changed. An in-shell, on-brand not-found page is on the M7 list.

**Not done then, tracked now.** Two checks were never performed and are carried into the M5.1c
§6.3 manual QA matrix: signing in as a **suspended client** (the suspended screen appears and every
mutation is refused server-side), and **inspecting network responses** to confirm the full bank
account number appears in no API response. The automated tests already assert the server-side half
of the second one.

**Both passed in M5.1c's manual QA** (owner, 2026-09-29), so the last outstanding item from M5.1b
is closed. See `audit/M5.1c_CHANGELOG.md` → "Manual QA (§6.3)".

---

## Roadmap

| Milestone | State |
|---|---|
| **M1** — Core architecture & marketplace foundation | ✅ complete |
| **M1.1** — Security & data integrity hardening | ✅ complete |
| **M2** — Marketplace & product selling | ✅ complete |
| **M3** — Payments & order lifecycle | ✅ complete |
| **M3.1** | ✅ complete |
| **M4** — Commission engine | ✅ complete |
| **M5** — Wallet, payouts & rewards | ✅ complete |
| **M5.1a** — Security & data integrity hardening | ✅ complete (`v0.3.1`, `v0.3.2`) |
| **M5.1b** — Role workspaces, navigation & settings | ✅ complete (`v0.3.3`) |
| **M5.1c** — Cleanup, robustness & docs consolidation | ✅ complete (`v0.3.4`) |
| **M5.2** — Order integrity | ✅ complete (`v0.3.5`); owner short QA passed on dev (2026-10-01) |
| **M6.1** — Reports & analytics, list pagination, client invites | ✅ complete (`v0.4.0`); owner QA passed on dev (2026-10-03) |
| **M6.2** — Client change requests, Part 1: photo field, catalogue, video intro | ✅ complete (`v0.4.1`; patch `v0.4.2`; both tagged locally) |
| **M6.3** — Client change requests, Part 2: ranks and the Special admin pool | ✅ complete (`v0.5.0`, tagged locally; not pushed); final owner QA passed on dev (2026-10-16) |
| **v0.5.1** — Security and money-path fixes from the `v0.5.0` diagnosis | ✅ complete (`v0.5.1`, merged as `67c5b73` and tagged locally; not pushed); owner QA passed on dev (2026-10-21) |
| **v0.5.2** — Tidy tables, the Users table redesign, who joined through your invite | ✅ complete (`v0.5.2`, merged as `daf3f88` and tagged locally; not pushed); owner QA passed on dev (2026-10-21) |
| **v0.5.3** — Security and correctness patch from the `v0.5.2` diagnosis | ✅ complete (`v0.5.3`, merged as `94bc40b` and tagged locally; not pushed); owner QA passed on dev (2026-10-22) |
| **M6.4** — Roles, GST, sizes and packs, the yearly Special admin pool, leaderboards | ✅ complete (`v0.6.0`, merged as `6326b42` and tagged locally; not pushed); final owner QA passed on dev (2026-10-26) |
| **v0.7.0** — A base price per size; commission on the base price minus GST; base prices private | ✅ complete (`v0.7.0`, merged as `091d3a6` and tagged locally; not pushed); owner QA passed on dev (2026-10-28) |
| **v0.5.4** — Code quality, accessibility and dead code from the `v0.5.2` diagnosis | planned |
| **Next intern** — The two 2% parts of the commission split; the profit calculation | not started; out of scope in M6.4 (`docs/HANDOVER.md`) |
| **M7** — Production, mobile apps & final polish | planned (`v1.0.0`, the launch) |
| **v1.1** — WhatsApp, buyer refund requests, Crop Scanner, invite share | planned, after launch |

**M2 note.** M2 delivered the marketplace frontend, the multi-seller cart and checkout preparation.
Authoritative payment, Purchase creation, seller-order creation and financial state transitions
came in M3.

### M5.2 — Order integrity (complete, `v0.3.5`)

Closed the order-lifecycle gaps M5.1c left alone. Plan, record and changelog: `audit/M5.2_*`.

- **P4** — Delivery confirmation: buyer, admin or auto-confirm; never the seller (SI-11).
- **P5** — Refunds before delivery with commission reversal and stock restore (SI-12), mock until M7.
- **P6** — Paise catalogue: `pricePaise` only, dev data migrated (SI-13).
- **I-25** (recover route removed), **I-39** (whole-number percentages), **D22** (typed test mocks).

### M6.1 — Reports & analytics (complete, `v0.4.0`)

Admin and client reports, I-42 pagination for every admin list with server-side search and
filters, client invites, and phone login removed. See "The `v0.4.0` record" above, and
`docs/ARCHITECTURE.md` section 6F.

### M6.2 — Client change requests, Part 1 (complete, `v0.4.1`; patch `v0.4.2`)

The photo field, `/store/catalogue` and the video intro. See "The `v0.4.1` / `v0.4.2` record" above,
and `docs/ARCHITECTURE.md` section 6G.

### M6.3 — Client change requests, Part 2 (complete, `v0.5.0`, local)

Ranks replace the units-sold rewards; the monthly Special admin profit pool; the delivery statistics
and their backfill; `creditWalletEntry`; the money-settings change log. The 18% chain is unchanged.
See "Where we are" above, and `docs/ARCHITECTURE.md` sections 5 and 6H.

### M6.4 — roles, GST, sizes and packs, the yearly pool, leaderboards (complete, `v0.6.0`, local)

See "Where we are" above and `docs/ARCHITECTURE.md` section 6L. The 18% chain is unchanged.

### Next intern — the two 2% parts and the profit calculation (not started)

Out of scope in M6.4 (plan §1 decision 11). The remaining 4% of the client's 30% split (a 2% client
reward pool and a 2% part still to be defined, both waiting on the client), and a profit
calculation so the yearly pool's net profit isn't typed in. `docs/HANDOVER.md` → "What's next" says
where each would attach.

### v0.5.4 — code quality, accessibility and dead code (planned)

The `v0.5.2` diagnosis findings the owner moved out of `v0.5.3` (approval of 2026-10-22), plus two
small items found since:
- **Accessibility:** labels on the address inputs; the account menu's semantics and keyboard
  behaviour.
- **Hard-coded values:** pixel and motion values that should be design tokens.
- **Dead code:** unused exports; the **unused `isSuperadmin()` helper in `firestore.rules`** (unused
  since `v0.5.3` fix 1; the compiler warns about it, lines 16–19, on every deploy).
- **Slow tests:** tests running close to the 5-second default timeout.
- **`tests/v053.active-sponsor.test.ts:82`** still mirrors the sign-up page's old
  `[current.role || 'client']` roles line (M6.4 D6); it passes because it seeds client invites only.
  Update it to the M6.4 role-set expression.

### Questions for the next client meeting

- When your sponsor buys from you, should they earn commission on their own purchase? (`v0.5.3`
  decision 4; today they do, as part of the seller's chain.)

### Carry-overs (ask or do at the next milestone)

- **The profit calculation** (so the yearly pool's net profit is computed rather than typed in): out
  of scope in M6.4; for the next intern (needs product cost prices and an expenses entry).
- **The user-role restructure** (client request #7): done in M6.4 (three role sets, SI-28).
- **The deferred M6.2 upload switch-on (C3):** see "Deferred owner steps (C3)" in the M6.2 record
  above.

### v1.1 — after launch (planned)

Moved out of M6 (owner decision, 2026-10-12) so M6.3 and the M7 launch fit the window. The design
in `audit/M6_PLAN.md` §5.2 is the starting point:

- **WhatsApp notifications** through a provider, with consent checked when a message is queued and
  again before every send (SI-15), and provider secrets that never leave the server (SI-16).
- **Buyer refund requests:** a buyer asks, a superadmin decides; it uses the notifications.
- **AI crop scanner:** a third-party service, not a custom model. Images are never stored, a quota
  is enforced on the server, and only catalogue products are recommended (SI-17).
- **WhatsApp share for invites**, checked on the hosted site.

### M7 — Production, mobile apps & final polish

**The first milestone permitted to touch production.** Everything that needs production access is
an M7 task; until then, stop and report rather than improvising.

- Create the viewer-only service account (M7-1) and re-enable the credentialled audit path (M7-2).
- Run the A1–A14 audit on real client data (M7-3); the blockers are A3 (status), A12 (commission
  config) and A9/A10 (bad invites and illegitimate superadmins).
- Owner-approved repairs, export-first and dry-run by default (M7-4).
- Deploy app, then rules (M7-5); production smoke test and re-audit (M7-6).
- The captured-payment caveat (M7-7): once Razorpay is real, a captured payment must never be left
  without an order, whatever the buyer's status.
- The policy call on non-client and suspended sponsors in commission chains (M7-8).
- **P3** — Abandoned pending purchases and orders, reconciled through a Razorpay webhook. Stock is
  not reserved at `checkout/init`.
- A cooling-off period after a bank-details change.
- From M5.2: a **scheduled auto-release** instead of the admin's "Release now"; **real Razorpay
  refunds** and webhooks, with P3 reconciliation; **refunds after delivery** and their clawback
  policy (wallet debits, reward rollback, revoked tiers — since M6.3: what happens to the delivery
  statistics, ranks and rank rewards a refunded delivery produced).
- E2E testing, responsive polish, and the Flutter WebView wrapper for Android and iOS.
- **Carried from M6.1** (`audit/M6_PLAN.md` §12):
  - the WhatsApp share check on the hosted site (a phone can't open localhost);
  - optional: phone login linked to existing accounts (the unlinked phone OTP login was removed);
  - D13: the `users` create rule should enforce `createdAt == request.time`;
  - D49: invites stored with an explicit `role: null` are invisible to plain admins; fix the data,
    next to audit A9;
  - report rollups, if data grows past the on-demand caps.
- **Carried from M6.2** (`audit/M6.2_PROGRESS.md`):
  - switching uploads on, if not done on dev before: the C3 owner steps above;
  - the contrast polish: primary button text 4.36:1, `Input` helper text 3.04:1, and darker gold and
    green badge text tokens (UX spec §6, §9 items 5 and 10);
  - an orphan clean-up script for unused uploaded images and videos;
  - server-side catalogue search past the 500-product client cap;
  - reusing an intro video's download token on re-register (today a second register invalidates
    the first URL; superadmin-only, low risk).
- **Carried from M6.3** (`audit/M6.3_PROGRESS.md`):
  - **incremental team counting** past 20,000 users (today the rank refresh reads every user and
    refuses above 20,000 with 422 `TOO_MANY_USERS`);
  - optional: a **server-side "approve all for a rank"** in the rank-reward queue (today bulk
    actions take at most 100 selected rewards per request);
  - **the rules test timeout:** `tests/firestore.rules.test.ts` has a 15-second per-test timeout
    (M6.3 D4; a first case timed out once at 5 seconds while the rules environment warmed up beside
    four emulator suites). If it recurs, run the rules suite in its own pass, as
    `storage.rules.xservice` already is. (`v0.5.1`'s first test run hit the same class of timeout
    in `tests/m61.me-reports.api.test.ts`, at the 5-second default, with four more emulator suites
    beside it; the file passed alone and the full re-run passed.)
- **Carried from `v0.5.1`** (owner decision, 2026-10-21):
  - **Next.js 16.4.x upgrade** (the `next/og` advisory);
  - **hide `/styleguide` in production;**
  - **live payments:** a verify refusal after Razorpay has captured the payment (`PURCHASE_CHANGED`
    or insufficient stock) must refund automatically, or sellers must not be able to cancel an
    order once its purchase has started payment. Not an issue with mock payments.
- **Carried from `v0.5.3`** (owner decision, 2026-10-22):
  - **Wire up or remove the unused razorpay package (follow-redirects advisory)** (diagnosis
    finding 10);
  - **sharp and @grpc/grpc-js advisories, with the Next.js upgrade.**
  - **Sign-up page: limit the name to 80 characters in the form, so a longer name can't leave a
    login without a profile (v0.5.3 DV1).**
- **Carried from M6.4** (`audit/M6.4_PROGRESS.md`):
  - deploy `firestore.rules` (X2, X3, X7) and the 29 indexes to production;
  - run the M6.4 migrations on real data, dry run first: `m64-roles`, `m64-gst`, `m64-sizes`,
    `m64-pool-settings`, the extended backfill (never `m64-qa-fy-seed`, which is dev QA only);
  - the first real financial year with sales, FY 2026–27, completes on 1 April 2027: its pool is
    the first non-demo approval;
  - admin invites with a sponsor (Q16: a separate decision, because it changes commission chains
    and chain sales);
  - incremental team counting (above) must also carry chain sales and the board fields;
  - the test timeouts: a long or slept machine makes emulator tests time out (E5 run 1); run
    `npm test` in the foreground on an awake machine.
- Remaining polish carried from M5.1c: `Button` `sm`/`icon` are 32px tall, below the 44px mobile
  touch target; the hard-coded pixel values in the frozen auth pages; an in-shell, on-brand
  not-found page; a colour tint scale to replace the 24 remaining `color-mix(…)` values; and a
  dedicated per-row Remove button in `/cart` (today `−` at quantity 1 removes the item and is
  announced as "Remove item").

---

## How we work

**Roles.**

- **The owner** decides scope, answers the open questions in a plan, runs the manual QA, and is the
  only one who touches the dev/demo Firebase project or creates a tag.
- **Claude** plans a milestone, writes the batch instructions, and reviews the result.
- **Claude Code** implements, one batch at a time, in this repository.

Human judgement gates architecture, authentication, security rules, payments, commissions, wallet
flows and UX. Automated tests passing is never sufficient on its own for any of those.

**Batches.** A milestone is split into numbered batches (B0, B1, …). Each batch is started only on
the owner's explicit go-ahead, and ends with:

1. a self-review against the plan's DO-NOT-CHANGE list;
2. **one** tooling run — `tsc`, `lint`, `npm test`, `npm run build` — not a run after every step;
3. a review archive (below);
4. a written report, and the record appended to the milestone's progress file.

**The plan is the contract.** The implementer revises the plan file only from exact edit
instructions, and bumps its revision number. Where the code and the plan disagree, **the code
wins** and the difference is reported as a deviation rather than silently reconciled.

**Stop and report.** If the code does not match what the plan describes, if a change would need an
existing test assertion changed, or if a task appears to need production access, the implementer
stops and reports instead of improvising.

**Review archives.** Every batch ends with an archive built from the committed tree:

```
git archive --format=tar.gz -o ../swaraj-agrotech-<milestone>-B<n>-<short-hash>.tar.gz HEAD
```

Archives are **only** ever built with `git archive`, never by zipping or tarring the working folder,
and they are written outside the repository. The hard gate runs first, before any other check:

```
tar -tzf <archive> | grep -E '(^|/)\.env|\.pem$|\.key$|node_modules/|\.next/|audit/live/|\.log$|\.(zip|tgz|tar|gz)$'
```

If that prints anything, the archive is deleted and the batch stops. `.env*` files are never read or
printed. Then the archive is checked for CR bytes, for a file count matching `git ls-files`, for the
batch's expected new and deleted files, and its size and sha256 are recorded.

**Documentation lives in the repository**, and the implementer updates it as part of the work.
There are two documents — this one and `docs/ARCHITECTURE.md` — plus the per-milestone records in
`audit/`. The owner does not hand-copy documentation between files, and standalone documents are
produced only for an explicitly documentation-only task.

**Demo and verification.** Demo screens use real components and real seeded data, never throwaway
mock UI, and demo records are identifiable as demo data. The simulated payment path is a
server-side flow gated on `NEXT_PUBLIC_ENABLE_MOCK_PAYMENT`
(`app/api/checkout/verify/route.ts:60`); a client can never mark an order paid, and that is
enforced in `firestore.rules`, not just the UI — `orders` is `allow create: if false` and
`allow update: if false`. When real Razorpay arrives in M7, its webhook fires the same internal
"order paid" event.

**An external UI redesign is reviewed independently** against the known-good baseline. It is never
auto-merged and never allowed to overwrite a checkpoint.

**Versioning.** `v0.x.y` are development/demo checkpoints. The first real release will be `v1.0.0`,
and releases after it `v1.1.0` and up. A checkpoint is tagged only after the owner's manual QA
passes.

---

## Running it locally

See `README.md` for prerequisites, environment variables and the full script list. In short:

```
npm ci
npm run dev            # http://localhost:3000
npm test               # the full suite, in the Firestore and Storage emulators (two Vitest passes)
npm run lint
npm run build
```

### Reproducing the data audit from a clean clone

The anomaly and clean datasets live in the repository, so anyone can reproduce the audit's findings
without developer-specific state:

```
npx firebase-tools@15.31.0 emulators:start --only firestore   # terminal 1
npm run seed:emulator -- --dataset=anomaly                    # terminal 2
npm run audit:emulator                                        # BLOCKED: A3, A9, A10, A12 (exit 1)
npm run seed:emulator -- --dataset=clean
npm run audit:emulator                                        # PASS (exit 0)
```

The seed script refuses to run unless `FIRESTORE_EMULATOR_HOST` is set **and** the project ID starts
with `demo-`. Expected per-check counts are in `scripts/audit/fixtures/expected.json`, and
`tests/m51b.fixtures.test.ts` runs the same sequence inside `npm test`.

`scripts/audit/m51a-live-audit.mjs` implements 14 checks (A1–A14). Until M7 it is **emulator-only by
code**: it refuses to start without both `--emulator` and `FIRESTORE_EMULATOR_HOST`, and it holds no
credential path. It is not a deployment gate in M1–M6.

### Deploying Firestore rules and indexes (dev/demo only)

```
npx firebase-tools@15.31.0 deploy --only firestore:rules --project swaraj-agrotech
npx firebase-tools@15.31.0 deploy --only firestore:indexes --project swaraj-agrotech
```

**M5.2 dev deploy history** (all by the owner, all dev, none to production):

| When | What | Why |
|---|---|---|
| 2026-09-29 (B3) | rules | the products transition shape (`pricePaise` accepted beside `price`), before the migration |
| 2026-09-30 (B5) | indexes | `orders (status, deliveryStatus, shippedAt)` for release-due; no delete prompt |
| 2026-09-30 (B7) | rules | products step 3 (`pricePaise` required, `price` forbidden) plus the `refunds` deny-all block |

**M6.1 dev deploy history** (all by the owner, all dev, none to production; M6.1 changes no rules):

| When | What | Why |
|---|---|---|
| 2026-10-02 (B5b) | indexes (3) | client reports: `orders (sellerId, status, createdAt DESC)`, `orders (buyerId, status, createdAt DESC)`, `commissions (recipientId, createdAt DESC)` |
| 2026-10-02 (B6b) | indexes (4) | `payouts (status, createdAt DESC)` for the tabs; `orders (status, deliveryStatus, updatedAt)` for release-due paging; `orders (sellerId, status, createdAt ASC)` and `commissions (recipientId, createdAt ASC)` for `dataStartDate` |
| 2026-10-02 (B6d) | indexes (2) | client invites: `invites (createdBy, status, expiresAt)`, `invites (createdBy, expiresAt DESC)` |
| after B7a (owner step) | indexes (2) | the D66 fix: `invites (createdBy, sponsorId, status, expiresAt)`, `invites (createdBy, sponsorId, expiresAt DESC)` |
| after B7a (owner step) | Firebase console | disable the **Phone** sign-in provider (phone login removed) |

Each deploy so far showed no delete prompt; the two B6c invites indexes stay declared after D66, so
none is expected next time either.

**M6.3 dev deploy history** (dev only, none to production; `--non-interactive`, so any delete would
be refused rather than prompted):

| When | What | Why |
|---|---|---|
| D4 | indexes (2) | the rank-reward queue: `rankRewards (status, unlockedAt DESC)` and `rankRewards (status, snapshot.reward.type, unlockedAt DESC)`; 25 declared; no delete prompt |
| D7a (2026-10-16) | rules | the `rewardProgress` and `rewardTransactions` blocks removed (the units-sold rewards); no rule added |

**M6.4 dev deploy history** (dev only, none to production; `--non-interactive`):

| When | What | Why |
|---|---|---|
| E1 (2026-10-25) | rules | X2: the `users` create rule compares the invite's role set |
| E2 (2026-10-25) | rules | X3: products written by the server only |
| E3b (2026-10-25) | rules | X7: product listings written by the server only (after the sizes migration) |
| E5 (2026-10-26) | indexes (4) | the leaderboards: `teamStats` `(boardRankId, activeMembers)` and `(boardBandId, chainSalesPaise)`, each ASC and DESC; 29 declared; no delete prompt; built in about 6 minutes |

Each rules deploy repeats the pre-M6.4 compiler warnings about the unused `isSuperadmin()` helper
(lines 16–19), a `v0.5.4` item.

### The M6.4 migrations (dev)

Each is dry run by default (`--apply` writes, a second run changes nothing) and uses the price
migration's guard. On dev, with the owner's own credentials loaded by Node:
`node --env-file=.env.local scripts/migrate/<script> --project swaraj-agrotech --i-understand-dev`.

| Script | What it did on dev | State |
|---|---|---|
| `m64-roles.mjs` | One `["admin"]` user → `["admin","client"]` | applied (E1); dry run: nothing to change |
| `m64-gst.mjs` | `gstBp: 0` on the 4 products | applied (E2); dry run: nothing to change |
| `m64-sizes.mjs` | 4 products → one "Standard" size at their old price; 7 listings → a Standard offer, pack of 1, with their old stock; 2 carts' lines → Standard, pack 1 | applied (E3b); dry run: nothing to change |
| `m64-pool-settings.mjs` | `moneySettings/adminPool` → the yearly shape (10%, ₹1 threshold, the five default bands, `bandsConfirmed: false`, the hand list kept); logged | applied (E4); dry run: nothing to change |
| `backfill-delivery-stats.mjs` (extended) | The 9 M6.3 markers gained `fy` (all FY 2026–27) and the year totals were written | applied (E4); dry run: 9 already-done |
| `m64-qa-fy-seed.mjs --two-accounts` | **Demo data:** FY 2025–26 totals for the two Admin + client accounts (₹5,000 → band 1; ₹80,000 → band 5), marked `demoSeed: true` | applied (E4); `--two-accounts --remove` deletes exactly those two documents. If the owner approves FY 2025–26 in QA, the wallet credits it pays stay |

The final dry run of each, in E6a, is in `audit/M6.4_PROGRESS.md`.

### The delivery-statistics backfill (M6.3)

`scripts/migrate/backfill-delivery-stats.mjs` gives every already-delivered order the delivery
statistics a new delivery records (`docs/ARCHITECTURE.md` section 6H), through the same per-order
markers, so a re-run changes nothing. It uses the price migration's guard (emulator with a `demo-`
project, or dev only, never production) and is a **dry run by default**; `--apply` writes. On dev,
with the owner's credentials loaded by Node (the script never reads an env file itself):

```
node --env-file=.env.local scripts/migrate/backfill-delivery-stats.mjs --project swaraj-agrotech --i-understand-dev
node --env-file=.env.local scripts/migrate/backfill-delivery-stats.mjs --project swaraj-agrotech --i-understand-dev --apply
```

`npm run migrate:delivery-stats` works on the emulator; on dev it is refused without the
credentials. **Dev is backfilled** (D4): 9 orders counted, and a second dry run reports 9
`already-done`. Run the dry run first, and before new deliveries where possible, so each member's
earliest delivery date is used. Production starts empty in M7 and needs no backfill.

### The price migration script

`scripts/migrate/prices-to-paise.mjs` (`npm run migrate:prices`) is dry-run by default and refuses
anything but the emulator (`demo-` project) or the dev project with `--project swaraj-agrotech
--i-understand-dev` and the owner's credentials from `node --env-file=.env.local`. **Dev is fully
migrated** (B3 wrote `pricePaise`, B7 dropped `price`); re-running it reports only skips. It stays in
the repository for M7's data setup. Detail: `docs/ARCHITECTURE.md` → "Catalogue prices in paise and
the migration script".

**Never to production before M7.** The emulator ignores indexes entirely, so nothing local needs
this; it is an explicit owner step against the dev/demo project.

`storage.rules` (M6.2) is deployed only when uploads are switched on: see "Deferred owner steps
(C3)". `0.5.0` needs nothing more on dev: its two indexes and its rules are deployed.

**Read any delete prompt — do not answer it by reflex.** A prompt offering to delete an index means
the live project and `firestore.indexes.json` disagree, which is information worth having. During
M5.1b and M5.1c a prompt recurred on every deploy because the dev project still held a stale
`products (active ASC, createdAt ASC)` index that the file no longer declared and no query used;
answering "No" out of habit kept it alive and the prompt with it. Answering "Yes" once removed it,
and the next deploy was silent. The live list matched the file's 11 indexes one for one, and the
M5.2 deploy of the 12th showed no delete prompt either. If a
prompt appears, check which index it names and why the file no longer declares it before deciding.

---

## Troubleshooting

**After changes that move or add routes, stop the dev server, delete `.next`, and restart. A stale
dev cache can return 404 for moved pages.**

This bites after a route is relocated (for example the M5.1b move of the authenticated pages into
the `app/(workspace)/` route group): the running `next dev` server keeps generated route types and a
module graph for the old paths, so a page that exists on disk can still 404, or `tsc` can report
errors in `.next/dev/types/*` that do not correspond to any source file.

```
# stop the dev server first (Ctrl+C), then:
rm -rf .next
npm run dev
```

The same applies before trusting `npx tsc --noEmit` while a dev server is live — `.next/dev/types`
is generated, gitignored scratch, and a half-written file there can fail the typecheck on its own.

**`npm run build` failing inside `.next/dev/types/validator.ts`** is the same problem wearing a
different hat, and it is confusing because the error names a file you never wrote:

```
.next/dev/types/validator.ts(503,52): error TS1005: '?' expected.
Failed to type check.
```

`tsconfig.json` includes `.next/dev/types/**/*.ts`, and a running `next dev` rewrites that file
whenever routes change. If the build reads it mid-write, it type-checks a truncated line. The file
is generated, so deleting it is safe and the build recreates it:

```
rm -f .next/dev/types/validator.ts && npm run build
```

Stopping the dev server first avoids it entirely.

**Checking the production build while a dev server is running.** `next dev` holds port 3000, so
start the production server on another port and check that one, or you will measure the dev server
by mistake:

```
npx next start -p 3123
```

**A check that cannot fail proves nothing.** Two traps cost real time in this repository and are
worth knowing. Git Bash's `grep` normalises CRLF before matching, so `grep -c $'\r'` reports 0 even
on content full of CR bytes — use `tr -cd '\r' | wc -c`. And a verification script that compares
against `git HEAD` rather than the working tree cannot see uncommitted changes, so it passes no
matter what you do. Both are recorded in `audit/M5.1c_PROGRESS.md` (D3, D17).

---

## Where the records live

| Path | What |
|---|---|
| `docs/ARCHITECTURE.md` | The system: roles, marketplace, commission engine, wallet, invariants, data model, design system |
| `docs/PROJECT_STATUS.md` | This file: current state, roadmap, how we work, running it, troubleshooting |
| `docs/design-reference/` | The original static design specimens the component kit was built from |
| `docs/HANDOVER.md` | **Start here if you are new:** the product, the repository map, how to run it, the money rules, how work is done, the dev data, git state and what's next |
| `audit/v0.7.0_PROGRESS.md` | The `v0.7.0` record: the owner's approval and S1 decisions, the protected-file exceptions, the pre-approved test changes, tooling, deviations and the archive |
| `audit/v0.7.0_CHANGELOG.md` | What `v0.7.0` changed, in release-note form |
| `audit/M6.4_PLAN.md` | The M6.4 plan (Rev 2): the owner's decisions, the inventory, the design, SI-28–SI-34, the exceptions X1–X10, the batches, the tests, the owner's answers |
| `audit/M6.4_UX.md` | The approved M6.4 UX spec (Rev 2) |
| `audit/M6.4_PROGRESS.md` | The M6.4 record: every batch, deviations D1–D47, the dev steps, the archives, the regression and the final owner QA checklist |
| `audit/M6.4_CHANGELOG.md` | What M6.4 changed, in release-note form |
| `audit/v0.5.3_PROGRESS.md` | The `v0.5.3` record: the owner's approval, each fix and its test, the protected-file diffs, the pre-approved test changes, tooling, the dev rules deploy and the archive |
| `audit/v0.5.3_CHANGELOG.md` | What `v0.5.3` changed, in release-note form |
| `audit/v0.5.2_PROGRESS.md` | The `v0.5.2` record: the owner's approval, the table fix and the pages checked, the Users table and Menu, who joined, the pre-approved test change, tooling and the archive |
| `audit/v0.5.2_CHANGELOG.md` | What `v0.5.2` changed, in release-note form |
| `audit/v0.5.1_PROGRESS.md` | The `v0.5.1` record: the owner's approval, each fix and its test, the pre-approved test changes, tooling, the dev rules deploy and the archive |
| `audit/v0.5.1_CHANGELOG.md` | What `v0.5.1` changed, in release-note form |
| `audit/M6.3_PLAN.md` | The M6.3 plan (client change requests, Part 2: ranks and the Special admin pool; Revision 5), with the owner's answers and its revision log |
| `audit/M6.3_PROGRESS.md` | The M6.3 implementation record: every batch, the D0 inventory, deviations DV1–DV28, the dev deploys and backfill, the §10 regression results and the final owner QA checklist |
| `audit/M6.3_UX.md` | The approved UX spec for the rank pages, the queue, the Users filters, the admin pool, the badge, the wallet labels, the cards and the reports sections |
| `audit/M6.3_CHANGELOG.md` | What M6.3 changed, in release-note form |
| `audit/M6.2_PLAN.md` | The M6.2 plan (client change requests, Part 1; Revision 6, the video intro in §2A), with the owner's decisions and its revision log |
| `audit/M6.2_PROGRESS.md` | The M6.2 implementation record: every batch, deviation (D1–D44), the §10 regression results and the final owner QA checklist |
| `audit/M6.2_UX.md` | The approved UX spec for the photo field, the catalogue and the intro (§2.5–§2.6 superseded by plan §2A where they differ) |
| `audit/M6.2_CHANGELOG.md` | What M6.2 changed, in release-note form |
| `audit/M6_PLAN.md` | The M6.1 plan; its old M6.2 section (WhatsApp, refunds, Crop Scanner) is now v1.1 |
| `audit/M6.1_PROGRESS.md` | The M6.1 implementation record: every batch, deviation and verification, and the owner QA checklist |
| `audit/M6.1_CHANGELOG.md` | What M6.1 changed, in release-note form |
| `audit/M6.1_UX.md` | The approved UX spec for the reports pages |
| `audit/M5.2_*` | The previous milestone's plan, progress record and changelog |
| `audit/M5.1c_*`, `audit/M5.1b_*`, `audit/M5_DIAGNOSIS.md` | Earlier milestone plans, progress files, changelogs and the I-xx finding list |
