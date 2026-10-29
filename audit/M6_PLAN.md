# M6 — Reports, Notifications & Crop Scanner: Implementation Plan

**Status:** **M6.1 APPROVED** (owner, 2026-10-01): Q1–Q10 all recommended options accepted (see §3 "Owner answers"). **M6.2 PENDING:** Q11–Q25 are answered at the start of M6.2 (C0). Rev 3 (plan-only) records the owner's decisions on Users/Payouts pagination, archive checks and WhatsApp send-time consent. Current state: `audit/M6.1_PROGRESS.md`.
**Revision:** 10 (plan-only: B6d recorded and met, phone login removed by owner decision with an auth-freeze exception for `app/login/page.tsx`, the B7a scope, §12 rewritten — see §13)
**Baseline:** `v0.3.5` (merge commit `5adf943`, lightweight tag; `master` at `c1d2c63` after the archive-record commit)
**Split (owner decision, 2026-10-01):** M6 is delivered in **two parts**, each with its own branch, QA, merge and tag:

| Part | Name | Scope | Branch | Target |
|---|---|---|---|---|
| **M6.1** | Reports & Analytics | Admin/superadmin reports page, client "My reports" page, CSV export, I-42 list pagination | `m6.1` from `master` | `v0.4.0` (see Q9) |
| **M6.2** | WhatsApp & Crop Scanner | WhatsApp notifications, buyer refund requests (they need notifications), the AI plant-health scanner | `m6.2` from `master` after `v0.4.0` | `v0.4.1` (see Q9) |

**Environment:** Firestore emulator + dev/demo Firebase (`swaraj-agrotech`) only. The environment boundary in `CLAUDE.md` applies in full. M6.2's external services (WhatsApp, AI) run against **test/sandbox accounts and allowlisted test phone numbers only**; production numbers, production templates and production traffic are M7.
**Sources:** `docs/ARCHITECTURE.md` §2 (roles: superadmin "view full analytics", admin "view dashboards"), §7 (AI Crop Scanner: a third-party service, not a custom model; WhatsApp events pending client confirmation), the M6 roadmap entry; `audit/M5.2_PLAN.md` §12; `audit/M5_DIAGNOSIS.md` I-42; a review of the v0.3.5 code (§1A).

---

## 0. Instructions to the implementer (Claude Code)

1. **A fresh session** reads `CLAUDE.md`, `AGENTS.md`, this plan and the part's progress file (`audit/M6.1_PROGRESS.md` or `audit/M6.2_PROGRESS.md`) once. **Same-session prompts** begin with a short state check only.
2. **M6.1** works on branch `m6.1`, cut from `master` at `c1d2c63`. **M6.2** works on branch `m6.2`, cut from `master` after the `v0.4.0` merge and its archive-record commit. Implement batches in §9 order. Each batch ends with a self-review, **one** tooling run (tsc, lint, test, build) and a report.
3. Where the code doesn't match this plan, **stop and report**. Any assertion change in an existing test: **stop and report**.
4. Nothing in §4 (DO NOT CHANGE) may be touched beyond the approved exceptions it lists.
5. **New npm dependencies:** none in M6.1. M6.2 may add at most what §3 answers approve, each with a one-line justification in the progress file. Prefer `fetch` against provider REST APIs over SDKs.
6. **Review and checkpoint archives (Rev 3, owner-approved definition).** At the end of every batch, and from the tag at each checkpoint:
   - **Build** with `git archive --format=tar.gz -o ../<name>.tar.gz <ref>` only. `<ref>` is the batch's last commit before its archive-record commit, or the tag for a checkpoint. Never zip or tar the working folder. Never open, read or print any `.env*` file.
   - **Run the checks in this order; (a) always first:**
     - **(a) Hard gate:** `tar -tzf <archive> | grep -E '(^|/)\.env|\.pem$|\.key$|node_modules/|\.next/|audit/live/|\.log$|\.(zip|tgz|tar|gz)$'` must print **nothing**. If it prints anything: delete the archive, stop, and report the matching **names only** (never contents).
     - **(b) Line endings:** `tar -xzOf <archive> --exclude='*.ico' --exclude='*.png' --exclude='*.jpg' --exclude='*.gif' --exclude='*.webp' --exclude='*.woff' --exclude='*.woff2' | tr -cd '\r' | wc -c` must print **`0`**. Every repository binary extension is excluded so a 0x0D byte inside a binary is never mistaken for a CRLF. Never use `grep -c $'\r'` (a false pass in Git Bash). If a binary type not in this list is added to the repository, add it to the exclusions and report it as a deviation.
     - **(c) Completeness:** `tar -tzf <archive> | grep -v '/$' | wc -l` must equal `git ls-tree -r --name-only <ref> | wc -l`.
     - **(d) Identity and content:** `gzip -dc <archive> | git get-tar-commit-id` must equal `git rev-parse <ref>^{commit}`. Then the batch-specific presence/absence and byte-identity checks the prompt lists. For a checkpoint: `package.json` `version`, `package-lock.json` `version` and `packages[""].version` all read the release version.
     - **(e) Fingerprint:** size in bytes and `sha256sum`, recorded in the progress file and in the report.
   - The archive is recorded in the progress file in a separate commit after the archive is built.
7. `git commit --only <paths>`. Don't rewrite history without asking. Commit before running any negative control.
8. **Plan edits:** applied by the implementer from the exact instructions in each prompt, committed alone.
9. **If `next dev` is running** when the tooling run is due, don't stop it: report and wait.
10. **Reports are read-only.** No M6.1 code writes to any money collection (orders, purchases, commissions, wallets, walletTransactions, payouts, reward*), and no M6.1 change touches a protected file.
11. **Secrets (M6.2):** provider keys and tokens live only in `.env.local` (gitignored) and are read on the server. Never logged, never returned to a client, never written to Firestore, never in an archive.

---

## 1. Goals

### M6.1 — Reports & Analytics
1. **Admin reports** (`/admin/reports`): sales, orders, products, sellers, commissions, payouts, network growth and rewards for a chosen date range, with charts and tables, scoped by role (Q1).
2. **Client reports** (`/store/reports`): a client's own sales, earnings, wallet movement, reward progress, and a team summary (Q2).
3. **CSV export** of every report table.
4. **I-42:** cursor pagination for the unbounded admin lists, and a bound on release-due's fallback query.
5. Every number is computed on the server from Firestore with the Admin SDK, in integer paise, bucketed in **IST** (Asia/Kolkata). A failed query is an error, **never a silent zero** (the I-30 rule).

### M6.2 — WhatsApp & Crop Scanner

> **Moved (2026-10-12):** this M6.2 scope (WhatsApp, buyer refund requests, the Crop Scanner, WhatsApp
> share for invites) is now **v1.1**, after launch. The new M6.2 — the client's change requests, Part 1
> (photo field, catalogue, video intro) — is `audit/M6.2_PLAN.md`; this section stays as the v1.1
> starting point.
6. **WhatsApp notifications** for the order, refund and payout events the owner approves (Q12), to users who have opted in, through an outbox so a notification can never block or roll back a money transaction.
7. **Buyer refund requests** (before delivery): the buyer asks, the superadmin approves (through the existing M5.2 refund route) or rejects, and both sides are notified.
8. **Crop Scanner:** a client photographs a plant, receives a likely diagnosis with guidance, and sees matching catalogue products. Third-party AI service (ARCHITECTURE §7), with quotas, input validation and a clear advisory disclaimer.

---

## 1A. What the v0.3.5 code does today (verified)

| # | Finding | Evidence |
|---|---|---|
| F1 | **No reports exist.** The admin overview returns point-in-time counts only (orders awaiting dispatch, payouts requested, active clients…) via `count()`/`sum()` aggregations; nothing is time-based. It follows the I-30 rule: a failed aggregation returns 500, never zeros. | `app/api/admin/overview/route.ts` |
| F2 | Neither orders nor purchases carry a payment timestamp: `checkout/verify` writes only `status` and `updatedAt` (`:179-184`); `Purchase.paidAt` exists only in `lib/types.ts:116` and is never written. M6.1 dates orders by `createdAt` (Q3a). | `lib/types.ts` Order / Purchase |
| F3 | **Every money document has the timestamps reports need:** `commissions.createdAt/availableAt/reversedAt`, `payouts.createdAt/updatedAt`, `walletTransactions.createdAt`, `rewardTransactions.createdAt`, orders `shippedAt/deliveredAt/refundedAt` (M5.2), `users.createdAt`. Unlocks live in `rewardUnlocks/unlock_{uid}_{tier}`. | `lib/types.ts`; `lib/wallet-server.ts:22,42,71,96,113` |
| F4 | **I-42 — unbounded admin lists:** `admin/users` (`users.get()`), `admin/orders` (`orderBy(createdAt).get()`), `admin/invites` (`invites.get()`), `admin/payouts` (`orderBy(createdAt).get()`). Release-due's fallback reads every paid+shipped order. | `app/api/admin/users/route.ts:20`, `orders/route.ts:44`, `invites/route.ts:35`, `payouts/route.ts:17`, `orders/release-due/route.ts:51` |
| F5 | **Existing indexes** that reports can reuse: `orders (status, createdAt desc)`, `orders (status, deliveryStatus, createdAt desc)`, `walletTransactions (userId, createdAt desc)`, `payouts (userId, createdAt desc)`, `commissions (recipientId, status)`. Range queries on `commissions`/`payouts`/`users` by `createdAt` alone use automatic single-field indexes; composite ones (e.g. `commissions (recipientId, createdAt)`) do not exist yet. | `firestore.indexes.json` (12 entries) |
| F6 | **No charting library, no CSV code.** The design system (tokens, `StatCard`, `Card`, `Table`, `Skeleton`, `ErrorState`, Framer Motion) is in place. | `package.json`; `components/ui/*` |
| F7 | **The client home already shows** balance, pending commission, order count, units sold and next reward tier (client SDK reads). | `app/(workspace)/page.tsx` |
| F8 | **No notification infrastructure:** no outbox, no preferences, no provider code. `users.phone` exists (from Firebase Auth sign-in), but there is no WhatsApp opt-in. | `lib/types.ts` UserProfile; repo-wide grep |
| F9 | **Firebase Storage** is initialised in `lib/firebase.ts` but unused: no storage rules, no emulator entry in `firebase.json`. | `lib/firebase.ts:4,28`; `firebase.json` |
| F10 | **The order lifecycle for refund requests exists:** `POST /api/admin/orders/refund` (superadmin, before delivery, idempotent) is the only refund path. | M5.2 §4.2 |

---

## 2. How reports compute (proposed; final after Q3, Q4, Q10)

- **One server route per audience**, Admin SDK only, `GET` with `from`, `to` (ISO dates, IST) and `granularity` (`day` | `week` | `month`). The client never queries money collections for reports.
- **Totals** use Firestore aggregations (`count()`, `sum()`) with the date-range filter.
- **Time series and top-N tables** read only the needed fields (`select(...)`) for documents in the range and bucket in memory, in IST.
- **Guards:** range ≤ 366 days; a per-request document cap (proposed 20,000 per collection). Over the cap → `422 RANGE_TOO_LARGE` ("narrow the range"), never a truncated answer.
- **Errors:** any failed query or missing index → 500 with a clear message (`needsIndex: true` when Firestore says so). No zeros on failure.
- **Money** stays integer paise end to end; the UI formats with the existing helpers (`formatPaise` for money tables, 2 decimals; `formatCataloguePaise` where catalogue prices are shown).
- **Rollups** (pre-aggregated daily docs) are deferred to M7: they would need writes inside protected money routes.

**Metric definitions** (Q10; all by order date unless stated):
| Metric | Definition |
|---|---|
| Gross sales | Σ `amountPaise` of orders with `status ∈ {paid, refunded}` |
| Refunds | Σ `amountPaise` of orders with `status = refunded` |
| Net sales | Gross − Refunds (= Σ of `status = paid`) |
| Delivered sales | Net sales where `deliveryStatus = delivered` (the commission-earning part) |
| Orders | count of orders with `status ∈ {paid, refunded}`; pending/failed/cancelled excluded |
| Average order value | Net sales ÷ count of `status = paid` |
| Units | Σ `items[].qty` of `status = paid` |
| Commission | Σ `commissions.amountPaise` by `createdAt`, split by status (pending / available / reversed) and by position (seller, L1…L4) |
| Payouts | Σ `payouts.amountPaise` by `createdAt`, split by status |
| New clients | users with `roles` containing `client`, by `createdAt` |
| Reward unlocks | `rewardUnlocks` docs by `unlockedAt` (`lib/wallet-server.ts:139`), per tier |

---

## 3. Decisions for the owner (recommended option first)

### M6.1 — answer before B0

| # | Question | Options | Recommended, and why |
|---|---|---|---|
| **Q1** | Who sees which admin reports? | **(a)** **Superadmin:** everything. **Admin:** sales, orders, products, sellers, network growth — **not** commissions, payouts or wallet totals. **(b)** Both see everything. **(c)** Superadmin only. | **(a).** ARCHITECTURE §2 gives the superadmin "full analytics" and admins "dashboards"; money flows (commissions, payouts) are superadmin business, like payout approval (SI-8). |
| **Q2** | Client "My reports" scope | **(a)** Own sales (as seller), own purchases total, commission earnings (by status and by level), wallet in/out, reward progress, plus a **team summary**: downline counts per level and team sales totals per level — **aggregates only**, no names of buyers or downline members' orders. **(b)** Own data only, no team section. **(c)** (a) plus a named list of direct recruits with their sales. | **(a).** The team view is what motivates a network seller, and aggregates avoid exposing other people's purchases. (c) can follow later if wanted. |
| **Q3** | Which date places an order in a period? | **(a)** `order.createdAt` (checkout start), labelled "order date". With mock payment this is the payment moment; with Razorpay the gap is minutes. **(b)** Add `paidAt` to orders — needs a change to `checkout/verify` (protected). **(c)** Join each order to its purchase's `paidAt` (one extra read per purchase). | **(a).** No protected-file change and no extra reads; revisit at M7 if real payment gaps matter. |
| **Q4** | Computation approach | **(a)** On demand, as §2 (aggregations + projected reads, IST buckets, caps). **(b)** Maintained daily rollup documents. | **(a)** now. (b) needs writes in protected money routes; it's the M7 answer if data volume grows. |
| **Q5** | Charts | **(a)** **Hand-built SVG components** (line and bar only) on design tokens: theme-aware, keyboard and screen-reader accessible (each chart has a data-table alternative), no dependency. **(b)** A chart library (e.g. Recharts, ~100 kB+). | **(a).** Your rule is no dependency without a clear need; two chart types don't justify one, and tokens/dark mode stay consistent. |
| **Q6** | Export formats | **(a)** **CSV** per table (UTF-8 with BOM so Excel opens it correctly; rupees with 2 decimals plus a raw-paise column), plus a print-friendly page (browser "Save as PDF"). **(b)** CSV only. **(c)** CSV + generated PDF (adds a dependency). | **(a).** Excel-ready data and a printable report, no new dependency. |
| **Q7** | Ranges and granularity | **(a)** Presets: Today, Last 7 days, Last 30 days, This month, Last month, Last 90 days, This year (Indian FY Apr–Mar optional), plus custom up to **366 days**; granularity day / week / month, auto-picked by range length and overridable. | **(a).** Covers daily operations and yearly views within the caps. |
| **Q8** | I-42 pagination in M6.1 | **(a)** **Yes:** cursor pagination (`limit` + `startAfter`, 25 per page, "Load more") for admin orders, users, payouts and invites; release-due's fallback query capped and paged. **(b)** Defer to M7. | **(a).** Reports raise data volume awareness; the same list code is touched anyway. |
| **Q9** | Versions | **(a)** M6.1 → **`v0.4.0`**, M6.2 → **`v0.4.1`**. **(b)** M6.1 → `v0.3.6`, M6.2 → `v0.4.0`. | **(a).** `v0.4.x` was reserved for M6 (M5.2 Q10); each part is a checkpoint. |
| **Q10** | Metric definitions | **(a)** As in §2's table (refunds counted in the period the **order** was placed). **(b)** Refunds counted in the period they were **made** (`refundedAt`). | **(a)** keeps Net = Gross − Refunds exact for every period. (b) is the accounting view; it can be added as a second refunds column later. |

**Owner answers (2026-10-01): M6.1 approved — Q1 (a), Q2 (a), Q3 (a), Q4 (a), Q5 (a), Q6 (a), Q7 (a), Q8 (a), Q9 (a) → M6.1 `v0.4.0`, M6.2 `v0.4.1`, Q10 (a).** The §4 M6.1 exception (release-due fallback paging, delivery path untouched) is **granted**. M6.1 adds **no** npm dependency and changes **no** rules.

**Rev 3 owner decisions (2026-10-01), recorded after the owner's review of three issues:**
1. **Pagination vs existing filtering — APPROVED: the full Users fix** (the lighter "leave Users unpaged until M7" option was **rejected**). Kept and required: server-side paginated Users browsing; a server-side Users search endpoint; the sponsor picker using that search endpoint; a server-side downline count; server-side Payouts status filtering; Orders and Invites pagination as proposed; and the corresponding tests. "Search the current page only" is **not acceptable** anywhere. Spec: §5.1 R6; tests: §6.
2. **Archive checks — APPROVED with a revised check (b):** the CR-byte check excludes **all** repository binary extensions (`*.ico *.png *.jpg *.gif *.webp *.woff *.woff2`), not only `*.ico`. Hard-gate ordering and checks (a)–(e) otherwise as proposed. Spec: §0 item 6.
3. **WhatsApp consent — APPROVED:** consent, notification settings and the phone number are **re-checked immediately before every send attempt, including retries**. Opted-out or disabled messages become `skipped` and are **never** passed to the provider. The 24-hour expiry and the dev allowlist suppression are kept. Spec: §5.2 W2/W3, SI-15; tests: §6.

**Rev 5 owner decisions (2026-10-01):**
- **D2 — APPROVED:** each list endpoint keeps its current response key (`users`, `orders`, `payouts`, `invites`) and adds `nextCursor`. The only test edits are additive mock methods in m51a.users-admin, m5.payouts, m4.orders.api and m51a.suspended, with no assertion change.
- **D5 — APPROVED:** the server-side `sponsorName` is shown to admins.
- **D12 — DECIDED (2026-10-01):** keep the 3-member rule, with the team total leaving out hidden levels. `/store/commissions` stays unchanged: per-order commission visibility for sponsors is inherent to the commission model, because a commission is a fixed percentage of the order.
- **UX approval (2026-10-01):** `audit/M6.1_UX.md` approved with five changes: (1) team privacy — a team level with fewer than **3** members shows its member count but not its sales total; the server never sends the number, and the page and the CSV show "Hidden: fewer than 3 members"; (2) sections fail independently — the page fetches each section with its own request; (3) "On this page" links are shown when there are more than 4 sections, which includes the admin page (5 sections); (4) KPI tiles at 320px wide step the value down to a smaller text size, never cut off or hidden; (5) the client "Commission earned" tile's subtext names the pending part, e.g. "incl. ₹640 pending".
**Rev 9 owner decisions (2026-10-02):**
- **D49 — ACCEPTED:** invites stored with an explicit `role: null` stay invisible to plain admins (Firestore's `role in ["client", null]` does not return them; unchanged since v0.3.0). The data fix goes on the M7 list next to audit A9 (§12).
- **Client invites — in M6.1 as B6c** (spec §5.1 R8, SI-18):
  - **Who can invite:** every active client.
  - **What a client invite is:** always role `client`, always with the creator as sponsor.
  - **The limit:** at most **20 open invites** (pending and not expired) per client.
  - **Admin invites (option C):** an admin or superadmin creating a **client** invite may choose its sponsor (an existing, active client). Admin-role invites stay sponsor-less.

**Rev 10 owner decisions (2026-10-02):**
- **D66 — FIX in B7a:** "Invite members" lists, counts and revokes only invites with `createdBy == uid` **and** `sponsorId == uid`. Invites an admin + client account made for another sponsor appear only on `/admin/invites` and don't count toward its 20; the count inside the create transaction uses the same rule.
- **Phone login — REMOVED in B7a.** The phone OTP login never reached a user's account: sign-up creates email/password accounts only, and the phone is stored as a profile field, not linked to the login. Login is email only.
  - **Auth-freeze exception:** `app/login/page.tsx` only (the Email/Phone switch, the phone input, `RecaptchaVerifier`, `signInWithPhoneNumber`, the code-entry step, `mapPhoneError`, the reCAPTCHA container and the `NEXT_PUBLIC_FIREBASE_PHONE_TEST` handling are removed; the email form is unchanged in behaviour). No other auth-freeze file changes.
  - The phone profile field at sign-up (`app/invite/**`) **stays** (M6.2 WhatsApp needs it).
  - Linking phone login to existing accounts is an optional M7 item (§12).
  - **Owner step after B7a:** disable the Phone provider in the Firebase console (dev).
- **D80 — forgot-password phone tab REMOVED in B7a-2 (owner decision 2026-10-03):** auth-freeze exception for `app/forgot-password/page.tsx` only — the "Phone" tab and its mock code step are removed; the email reset flow is unchanged in behaviour.

### M6.2 — answer now, or at the start of M6.2 (a provider check in C0 may change the facts)

| # | Question | Options | Recommended, and why |
|---|---|---|---|
| **Q11** | WhatsApp provider | **(a)** **Meta WhatsApp Cloud API directly** (no middleman fee; free test number with a few verified recipient numbers for dev; you create the Meta app and business account). **(b)** An Indian BSP (AiSensy, Interakt, Gupshup…): easier dashboard and template help, monthly fee on top. **(c)** Twilio. | **(a)** for M6.2, behind a small provider adapter so a BSP can be swapped in at M7 without touching callers. C0 re-checks current Meta terms and pricing. |
| **Q12** | Which events send a WhatsApp message? | **(a)** Buyer: order confirmed, shipped, delivered, refunded, refund request approved/rejected. Seller: new paid order, commission available. Sponsors (L1–L4): commission available. Client: payout approved, completed, rejected. **(b)** A smaller first set: buyer shipped/refunded; seller new order; payout completed. | **(a)**, each switchable on/off by the superadmin in `settings/notifications`, so you can start small without code changes. |
| **Q13** | Phone number and consent | **(a)** A **"WhatsApp updates" opt-in** in `/settings`: number pre-filled from the profile phone, editable, stored in E.164 with `optInAt`; opt-out anytime; nothing is sent without opt-in. **(b)** Use the profile phone for everyone automatically. | **(a).** WhatsApp's policy requires opt-in, and it's the right default for users. |
| **Q14** | How events are recorded (protected-file approval) | **(a)** **Outbox:** the routes that change order/payout state write a `notifications/{id}` document **inside the same transaction** (deterministic id, so retries can't duplicate); a separate sender delivers it after the response. Needs approved exceptions for `checkout/verify`, `admin/payouts/process`, `update-delivery` (via `lib/delivery-server.ts`), `admin/orders/refund` and `release-due` — **one additive write each, no other change**, proven by tests. **(b)** No changes to money routes: a sweeper compares order/payout states since a cursor and enqueues notifications (slower, more reads, more edge cases). | **(a).** Atomic, exactly-once enqueue; a WhatsApp outage can never affect a payment. The diff per route is one `t.set(...)`. |
| **Q15** | How queued messages are sent before M7 (no scheduler) | **(a)** The API route that enqueued them triggers delivery right after its transaction commits (best effort), plus an admin "Send pending notifications" action for anything that failed; M7 adds a scheduled sender. **(b)** Admin action only. | **(a).** Messages go out within seconds in normal operation. |
| **Q16** | Template languages | **(a)** English + Marathi. **(b)** English only. **(c)** English + Hindi + Marathi. | Your call: it depends on your farmers. Each language is a separate template Meta must approve. |
| **Q17** | Dev sending | **(a)** Real messages, **only** to numbers listed in `WHATSAPP_ALLOWED_RECIPIENTS` (your own test phones); every other recipient is recorded as `suppressed`. **(b)** Mock adapter only in M6.2; real sending first in M7. | **(a).** You can see real messages on your phone during QA without any risk to real users. |
| **Q18** | Buyer refund requests | **(a)** **Yes, in M6.2:** a buyer can request a refund on a **paid, not yet delivered** order (reason required); one request per order; the superadmin approves (runs the existing refund) or rejects (with a reason); both sides notified. **(b)** Not in M6. | **(a).** It was deferred from M5.2 precisely because it needs notifications. Post-delivery refunds stay M7. |
| **Q19** | Who can use the Crop Scanner? | **(a)** Any signed-in **client**. **(b)** Clients and admins. **(c)** Also visitors without an account. | **(a).** It's a client benefit, and signing in makes quotas and abuse control simple. |
| **Q20** | AI service type | **(a)** A **general vision-language model API** (e.g. Anthropic Claude, Google Gemini or OpenAI) with a strict JSON answer format: flexible, works in Marathi/Hindi, describes symptoms and care steps. **(b)** A **specialised crop-disease API** (e.g. Kindwise crop.health): trained on crop diseases with probabilities, English labels, narrower answers. **(c)** Hybrid: (b) for the diagnosis, (a) for the explanation in the user's language. | **Decide after C0's spike.** C0 runs the same 10–15 real photos of your crops through the top two candidates and compares accuracy, language quality and cost per scan. |
| **Q21** | Are photos stored? | **(a)** **No.** The photo goes from the browser to our API and on to the AI service, then is discarded; we store only the result, crop, date and user. **(b)** Store in Firebase Storage (needs Storage rules, the Storage emulator and, for new projects, the Blaze plan). | **(a).** Privacy, no storage cost and no new rules surface; history still shows every diagnosis. |
| **Q22** | Product recommendations | **(a)** **A mapping table** the superadmin maintains: issue category (e.g. fungal leaf spot, nutrient deficiency, pest) → catalogue products. The AI only names the category; the app picks the products. **(b)** The AI chooses products from the catalogue list itself. | **(a).** The AI can never invent a product or a claim; you control exactly what is recommended. |
| **Q23** | Scan quota | **(a)** 5 scans per client per day, superadmin-adjustable. **(b)** 10. **(c)** Unlimited. | **(a)** while costs are unknown; adjustable without code. |
| **Q24** | Scanner output language | **(a)** The user picks English or Marathi (default English). **(b)** English only. | Matches Q16. |
| **Q25** | Scanning by sending a photo on WhatsApp | **(a)** **M7.** It needs an inbound webhook on a public URL (production hosting). **(b)** M6.2 through a dev tunnel. | **(a).** Web scanner in M6.2; WhatsApp intake once the app is hosted. |

---

## 4. DO NOT CHANGE (unless listed as an approved exception)

| Area | Items |
|---|---|
| Authentication freeze | `components/AuthProvider.tsx`, `app/login/**`, `app/forgot-password/**`, `app/invite/[token]/**`, `lib/firebase.ts`. **`app/login/page.tsx`: edited once in M6.1 B7a by owner approval (phone login removed, Rev 10).** **`app/forgot-password/page.tsx`: edited once in M6.1 B7a-2 by owner approval (phone tab and mock code step removed, D80).** |
| Guards and engine | `lib/server-guards.ts` (import only); `lib/commission-engine.ts`; `lib/commission-server.ts`; `lib/wallet-server.ts`; `lib/money.ts`; `lib/order-transitions.ts`; `lib/delivery-config.ts` |
| Money routes | **M6.1: all of them, no exceptions.** `checkout/init`, `checkout/verify`, `orders/update-delivery`, `orders/cancel`, `payouts/request`, `admin/payouts/process`, `admin/orders/refund`, `admin/orders/release-due` (**M6.1 exception:** release-due's fallback query is paged/capped — Q8a — with no change to the delivery path), `lib/delivery-server.ts`. **M6.2 exceptions:** only the single additive outbox write per route that Q14(a) approves. |
| IDs and state machines | `comm_*`, `wallet_txn_*`, `req_*`, `unlock_*`, `reward_txn_*`, `refund_*`; the order, delivery, refund and payout state machines. |
| SI-1 … SI-13 | Unchanged. New invariants SI-14 … SI-18 are added (§5.4). |
| Rules | M6.1: **no rules change** (reports go through the Admin SDK). M6.2: new deny-all blocks for server-only collections (`notifications`, `cropScans`, `refundRequests`) and an owner-only rule for the user's notification preferences, if Q13(a) stores them client-side; existing rules tests pass unchanged. |
| Out of scope for M6 | Rollups (M7), scheduled jobs (M7), production WhatsApp numbers and templates (M7), WhatsApp photo intake (M7), post-delivery refunds (M7), custom ML models (never, per ARCHITECTURE §7). |

---

## 5. Scope

### 5.1 M6.1 — Reports & Analytics

**R1. Shared foundation (pure, tested):** `lib/reports/`:
- `range.ts`: presets → `[fromMillis, toMillis)` in IST; validation (≤ 366 days, from ≤ to, not in the future beyond today); default granularity by length (≤ 31 days → day, ≤ 120 → week, else month); bucket keys and labels in IST (weeks start Monday).
- `metrics.ts`: the §2 definitions as pure functions over plain rows (so tests don't need Firestore).
- `csv.ts`: RFC 4180 quoting, UTF-8 BOM, formula-injection guard (cells starting with `= + - @` prefixed with `'`), paise → rupee text without float drift (reuse the integer method of `paiseToRupeesInput`).
- `components/charts/LineChart.tsx`, `BarChart.tsx` (Q5a): SVG, responsive, tokens only, focusable points with tooltips, `prefers-reduced-motion` respected, and a "View as table" toggle.

**R2. `GET /api/admin/reports`** (admin/superadmin; SI-14). **Rev 5: one section per request** — `GET /api/admin/reports?section=<name>&from=&to=&g=`. Each request succeeds or fails on its own, and the page requests its sections in parallel. Sections allowed for the caller's role (Q1):
- `summary`: the KPIs (gross, refunds, net, delivered, orders, AOV, units) for this period and for the previous one, with the change for each;
- `sales`: KPIs (gross, refunds, net, delivered, orders, AOV, units) and the time series of net sales and orders;
- `fulfilment`: counts by delivery status for orders in range; average days paid → shipped → delivered (from `shippedAt`/`deliveredAt`);
- `products`: top 10 by units and by net sales;
- `sellers`: top 10 by net sales (name, orders, units, net);
- `network`: new clients series; active vs suspended totals;
- **superadmin only:** `commissions` (by status, by position, series), `payouts` (by status, series), `rewards` (unlocks per tier).
A superadmin-only section requested by an admin → 403; an unknown section → 400 (Rev 5); never silently omitted. One route file plus `lib/reports/admin-server.ts` for the queries.

**R3. `/admin/reports` page:** date-range bar (presets + custom, granularity), KPI `StatCard`s with the previous-period comparison (same length, immediately before), charts, tables; each table has **Export CSV**; a **Print** view. Loading skeletons; `ErrorState` with retry; an explicit "No orders in this period" empty state (distinct from an error). Admin navigation gains "Reports".

**R4. `GET /api/me/reports`** (any active client; SI-14: data for the **caller only**, uid from the token, never from a parameter):
- `selling`: own net sales, orders, units, series, top products;
- `earnings`: commission by status and by position, series; wallet credits/debits in range from `walletTransactions`;
- `buying`: own purchases count and total;
- `rewards`: units sold, unlocked tiers, next tier;
- `team` (Q2a): downline members per level (L1…L4, following `sponsorId`), and per-level team net sales — **counts and totals only**. Downline traversal is bounded (max 4 levels, cap 5,000 members; over cap → `422 TEAM_TOO_LARGE`). **Team privacy (Rev 5, owner-approved):** a level with fewer than 3 members returns `members` and `teamSalesPaise: null` with `hidden: "too_few_members"`; nothing else about that level is sent.

**R5. `/store/reports` page:** the same building blocks as R3, client sections only; linked from the client navigation and the client home.

**R6. I-42 pagination (Q8a; Rev 3 strategy, owner-approved).** Common contract: list endpoints accept `limit` (default 25, max 100) and `cursor` (an opaque, server-validated document id; unknown or malformed → `400 INVALID_CURSOR`) and each list endpoint keeps its current response key (`users`, `orders`, `payouts`, `invites`) and adds `nextCursor` (D2) (`nextCursor: null` on the last page). Pages gain "Load more". **No filter or search may operate on the loaded page only.** What the v0.3.5 pages do today and how each stays correct:

| List | Today (v0.3.5) | After R6 |
|---|---|---|
| **Admin Orders** | `status`/`deliveryStatus` filters already server-side (query params); no search | Paged with `orderBy(createdAt desc)` + cursor; filters unchanged; existing indexes cover every combination |
| **Admin Invites** | Admin scope already in the query (`role in [client, null]`); no search | Paged in document-id order (today's implicit order); no filter may be applied after the page limit |
| **Admin Payouts** | Reads all payouts; status filter runs **in the browser**, default tab **"requested"** (`admin/payouts/page.tsx:71,114`) — paging that would hide older requests from the queue | `GET /api/admin/payouts?status=<requested\|approved\|completed\|rejected>` filters **on the server** (new index `payouts (status, createdAt desc)`); each tab click refetches page 1 for that status, so the "requested" queue always contains every request; each tab shows its total from a `count()` aggregation; `userName` join stays per page. The **All** tab: no status filter, paged by `createdAt desc`, its total from `count()`. |
| **Admin Users — browse** | Reads **all** users (`users.get()`); admin scope (clients only) is filtered **after** the read (`admin/users/route.ts:33`) | Paged in **document-id order** (today's implicit order). Admin scope is applied while reading: the server reads batches and keeps only in-scope users until the page holds `limit` rows or the collection ends, scanning at most 500 documents per request; if the scan cap is reached first it returns the rows found with a `nextCursor` (= last scanned id), so a page is only ever short, never wrong. Each page includes `sponsorName` for its rows, resolved in one `getAll` of the distinct sponsor ids (the payouts `userName` pattern), replacing the browser-side `sponsorLabel` lookup |
| **Admin Users — search** | Name/email search filters the loaded list in the browser (`page.tsx:134`) | New `GET /api/admin/users/search?q=&role=&exclude=` (admin/superadmin; same scope rules as browse): `q` ≥ 2 characters; matches **all** users server-side — case-insensitive substring on name and email, or an exact uid; reads with `select(name, email, roles, sponsorId, status, createdAt)`; returns at most 50 matches plus `more: true` when there are more ("refine your search"). It first counts the collection; above **10,000** users it refuses with `422 SEARCH_TOO_BROAD` instead of scanning (indexed search fields are the M7 answer). While a search is active its results replace the browse list |
| **Sponsor picker** | Candidates = loaded users with the client role, minus the target, filtered in the browser (`page.tsx:143`) | Uses the search endpoint with `role=client&exclude=<target uid>`; the current sponsor is shown by name from the row's `sponsorName`; the server's existing `assertSponsorAssignable` remains the authority on every save |
| **Downline count** | Counted from the loaded list in the browser (`page.tsx:151`) | New `GET /api/admin/users/[uid]/downline-count` (superadmin, the only role that opens that dialog): `count()` of `users where sponsorId == uid`, fetched when the dialog opens; the PATCH route's own downline guard (`users/[uid]/route.ts:141`) is unchanged and still authoritative |

Release-due's fallback query reads in pages of 200 using `orderBy(updatedAt)` + cursor, and the response's `remaining` stays correct. The delivery path is untouched. **Rev 8:** the fallback query adds `updatedAt <= cutoff`, so it reads only old paid, shipped orders (index `orders (status, deliveryStatus, updatedAt)`); orders that have `shippedAt` are dropped in memory, and the direct `shippedAt <= cutoff` query is unchanged.

**B6 UI spec (Rev 8; tokens only, with full interaction states):**
- **"Load more":** an outline button centred below each list table, with a loading spinner while fetching. When `nextCursor` is null it is replaced by a muted "That's everything" line. After loading, a polite live region announces "25 more loaded". A failed load shows an inline error with Retry, and the rows already loaded stay.
- **After an action on a row** (status change, roles, sponsor, payout processing, refund, delivery): the current view reloads from page 1, with the current filter, tab or search kept. Never patch only the loaded page.
- **Users search:** the existing search box calls the server after 300 ms of no typing, at 2 or more characters, with a small spinner in the field. At 1 character it shows the helper text "Type at least 2 characters". Results replace the list, under a line like "12 results for 'ram'", or "50+ results — refine your search" when `more` is true. Clearing the box returns to browsing from page 1. Empty results show "No users match 'x'"; an error shows `ErrorState` with Retry.
- **Sponsor picker dialog:** the current sponsor is shown at the top, by name. The search field uses the same 300 ms / 2-character rule. "No sponsor" stays as an option. Loading, empty ("No clients match 'x'") and error states. The radio list stays keyboard-navigable.
- **Downline warning (roles dialog):** fetched when the dialog opens, showing "Checking downline…" meanwhile. If the fetch fails it shows "Couldn't check this user's downline. The server will still block the change if they sponsor anyone." It never shows 0 on a failure.
- **Payout tabs:** labels carry counts: "Requested (3)", "All (12)". Switching a tab loads page 1 of that status. The default stays "Requested".

**R7. Indexes:** whatever R2/R4/R6 need (expected: `commissions (createdAt)` range is single-field; `commissions (recipientId, createdAt)`, `walletTransactions (userId, createdAt)` exists, `users (sponsorId, …)` if needed, `orders (sellerId, status, createdAt)`, `orders (buyerId, status, createdAt)`). Rev 3 adds `payouts (status, createdAt desc)` (R6). Rev 4 adds `orders (status, deliveryStatus, updatedAt)` for the paged release-due fallback, landing in B6 (D3). The B0 expected set: `payouts (status, createdAt desc)`, `orders (sellerId, status, createdAt)`, `orders (buyerId, status, createdAt)`, `commissions (recipientId, createdAt)`, possibly `users (roles, createdAt)`; each is confirmed when its batch builds the query. **Rev 6:** R2 needed no new index (D14): its queries use the existing `orders (status, createdAt DESC)` and `users (roles, status)` composites and single-field indexes. The `payouts (status, createdAt desc)` and `orders (status, deliveryStatus, updatedAt)` indexes arrive in B6 and are deployed by the owner in B6b; R4's indexes, if any, are listed in B5's report. Each new index is additive and listed in the batch report.
**R8. Client invites (Rev 9, owner decision 2026-10-02; B6c; SI-18).**
- **`POST /api/me/invites`** — an active caller with the `client` role. One transaction:
  1. the caller is read first (`requireActiveCallerInTxn` with the client role, SI-7);
  2. the caller's open invites are counted (`createdBy == uid`, `status == "pending"`, `expiresAt > now`); at **20** or more → **409 `INVITE_LIMIT`** with `limit` and `openCount`;
  3. the invite is written.

  The document has exactly the shape an admin client invite has: `{ token, sponsorId: uid, sponsorName: <caller name or email>, createdBy: uid, status: "pending", expiresAt: now + 7 days, role: "client" }`, with a 32-hex-character token from `crypto.randomBytes(16)`. Any `role` or `sponsorId` in the request body is ignored.
- **Concurrency of the limit.** The count is read inside the create transaction. Firestore documents its transactions as serializable, but it does not document whether a query or `count()` read inside a transaction stops a concurrent transaction from inserting a document that matches it, and the emulator is no evidence for production. The plan therefore does not rely on it: **the limit can be exceeded only by simultaneous requests from the same client** (by at most the number of creates in flight together), never by requests made one after another. Every later create is refused until the client is back under 20.
- **`GET /api/me/invites`** — the caller's own invites only (`createdBy == uid`), newest first, paged with the B6 contract (`{ invites, nextCursor }`, `limit`, `cursor`). Invites carry no `createdAt`; `expiresAt` is always creation + 7 days, so "newest first" is `orderBy(expiresAt desc)`. Each row: `token`, `status` (`pending`, `consumed`, or `expired` — a pending invite whose `expiresAt` has passed), `expiresAt`, `consumedAt`, and the link path `/invite/<token>`. Never `consumedBy` or the name of whoever joined. The response adds `openCount` and `limit: 20`.
- **`DELETE /api/me/invites/[token]`** — the caller's own pending invite only, deleted in a transaction (caller read first). Someone else's → 403; consumed or expired → 409; unknown → 404.
- **Admin invites, option C (`POST /api/admin/invites`):** an optional `sponsorId`, allowed only for a client invite. Inside the existing transaction, after the caller read, the chosen sponsor is read: it must exist, hold the client role and be active, else **400 `INVALID_SPONSOR`** with the reason; `sponsorName` is the sponsor's name or email. Without `sponsorId`, today's D2 rule applies unchanged (a client-capable creator becomes the sponsor; otherwise the invite is sponsor-less, "Swaraj Agrotech"). `sponsorId` on an admin-role invite → 400. SI-1 … SI-4 unchanged.
- **Unchanged:** `firestore.rules` (invites are written with the Admin SDK, the client `create` rule stays false, and the `users` create rule already accepts a client-made invite), `app/invite/[token]/**` (auth freeze), and the sign-up flow.
- **Indexes:** `invites (createdBy, status, expiresAt)` for the open-invite count; `invites (createdBy, expiresAt DESC)` for the list. Additive; the owner deploys them in B6d.
- **UI** (the owner approved this spec by sending the B6c prompt; tokens only, full interaction states, mobile first):
  - **`/store/invites` "Invite members":**
    - a nav item in the Earnings group, plus a link from `/store/reports` → Team;
    - the header line "Each invite link works once and expires after 7 days. People who join through your link join your team.";
    - "Create invite link", with a loading state and the counter "3 of 20 open invites". At 20 the button is disabled, with the helper text "You have 20 open invites. Revoke one or wait for one to be used or expire.";
    - a new invite appears at the top with its full link, **Copy link** ("Copied", announced) and **Share** (`navigator.share` where available, so WhatsApp is offered on phones; otherwise only Copy). The share text is "Join my team on Swaraj Agrotech: <link>";
    - the list is paged with Load more. Each row has a Pending / Joined / Expired badge and "Expires <date>" or "Joined <date>". Pending rows have Copy, Share and Revoke; Revoke opens a confirm dialog that can't be dismissed while working ("Revoke this invite? The link will stop working."). No names of who joined;
    - states: loading skeleton; empty ("You haven't created any invites yet."); ErrorState with Retry; a 409 at the limit shown inline.
  - **`/admin/invites`:** for a client invite, a Sponsor field on the B6 user search (`role=client`):
    - the default is "You" (client-capable creator) or "Swaraj Agrotech (no sponsor)";
    - the chosen name is shown before creating;
    - the field is hidden for admin-role invites;
    - `INVALID_SPONSOR` is shown inline.

### 5.2 M6.2 — WhatsApp & Crop Scanner (provisional; revised to Rev N at C0 with the answers and spike results)

> **Moved (2026-10-12):** this M6.2 scope (WhatsApp, buyer refund requests, the Crop Scanner, WhatsApp
> share for invites) is now **v1.1**, after launch. The new M6.2 — the client's change requests, Part 1
> (photo field, catalogue, video intro) — is `audit/M6.2_PLAN.md`; this section stays as the v1.1
> starting point.

**W1. Preferences and consent (Q13a):** `/settings` gains "WhatsApp updates": phone (E.164, Indian numbers validated), opt-in switch, language (Q16), per-category toggles (orders, earnings, payouts). Stored server-side via `POST /api/me/notifications` in `users/{uid}/private/notifications` (or a server-only `notificationPrefs/{uid}`), with `optInAt`/`optOutAt`.

**W2. Outbox (Q14a):** `notifications/{event}_{entityId}_{recipientUid}` — deterministic id; `{ event, recipientUid, templateKey, params, language, status: queued|sending|sent|failed|skipped|suppressed|expired, skipReason, attempts, leaseUntil, lastError, providerMessageId, createdAt, sentAt }`. **No phone number is stored in the outbox** (Rev 3): the number is read from the recipient's current preferences at send time. Written inside the existing transactions as **one additive `t.set`** (exceptions in §4); written only if the recipient has opted in *and* the event is enabled in `settings/notifications`, otherwise not written at all (so no personal data is queued without consent). Params hold only what the template needs (first name, order short id, amount text) — no addresses, no bank details.

**W3. Sender:** `lib/notify/` with a provider adapter interface (`send(template, to, params, language)`), a **Meta Cloud API adapter** (Q11a, `fetch`, no SDK), and a **mock adapter** used by every test. Delivery after commit (Q15a); retries with backoff up to 5 attempts; `POST /api/admin/notifications/send-pending` (admin/superadmin); `/admin/notifications` log page (status counts, skip reasons, last errors, resend).

**Send-time consent (Rev 3, owner-approved; SI-15).** Every send attempt — first attempt and every retry, whether triggered after commit or by "Send pending" — begins with a **claim transaction**:
1. Read the notification. Continue only if it is `queued`, or `failed` and due for a retry, and not under a live `leaseUntil`.
2. **Expiry:** if `createdAt` is more than **24 hours** ago → set `expired`; stop. No provider call.
3. Read the recipient's **current** notification preferences and `settings/notifications`.
4. If the recipient has opted out → `skipped`, `skipReason: "opted_out"`; if the message's category is switched off by the recipient → `skipped/category_off`; if the event is disabled by the superadmin → `skipped/event_disabled`; if there is no valid phone → `skipped/no_phone`. Stop. **No provider call, never retried.**
5. **Dev allowlist (Q17a):** if the current phone is not in `WHATSAPP_ALLOWED_RECIPIENTS` → `suppressed`; stop. No provider call.
6. Otherwise set `sending` with a short `leaseUntil` (so two senders cannot both send) and commit.
Then, outside the transaction, call the provider with the phone read in step 3, and record `sent` (with `providerMessageId`) or `failed` (with `lastError`, `attempts + 1`). Statuses are distinct and final where stated: `skipped` (consent or settings at send time), `suppressed` (dev allowlist), `expired` (older than 24 h). An opt-out does not need to touch queued messages; the send-time check covers them. Residual window, documented rather than hidden: an opt-out committed after step 6's claim but before the provider call cannot be honoured for that one message.

Dev allowlist (Q17a) as above.

**W4. Buyer refund requests (Q18a):** `POST /api/orders/refund-request` (buyer of the order; paid; delivery pending or shipped; reason 3–200; one per order: `refundRequests/{orderId}`), `POST /api/admin/refund-requests/decide` (superadmin; approve → calls the same refund logic as M5.2 inside one transaction, or reject with a reason). UI: buyer "Request refund" on eligible orders; `/admin/refund-requests` queue; notifications to buyer and seller.

**S1. Crop Scanner API:** `POST /api/scanner` (active client; quota Q23 per IST day, counted in `cropScanQuota/{uid}_{yyyy-mm-dd}` transactionally). Input: one image (JPEG/PNG/WebP, ≤ 5 MB, re-encoded/resized client-side to ≤ 1600 px), optional crop name, language (Q24). Server: validates type by magic bytes, calls the provider adapter (Q20), validates the provider's answer against a strict schema, maps the issue category to products (Q22a), stores `cropScans/{id}` `{ uid, crop, language, result, category, productIds, provider, createdAt }` (no image, Q21a), returns the result.

**S2. Scanner UI:** `/scanner` — mobile-first: take or choose a photo, preview, crop field, "Analyse"; result card (likely issue, confidence in words, symptoms, what to do now, prevention, "consult an agronomist if…"), recommended products with Add to cart; `/scanner/history`. A permanent advisory disclaimer. Remaining quota shown.

**S3. Scanner settings (superadmin):** `/admin/scanner`: daily quota, enabled languages, the category → products mapping table, on/off switch.

### 5.3 What the outbox exception looks like (Q14a, for approval clarity)

In each approved route, inside the existing transaction, after the reads and alongside the existing writes:
```ts
const notif = await planNotification(t, db, { event: "order.shipped", entityId: orderId, recipientUid: order.buyerId });
// planNotification READS the recipient's prefs — so it must run in the reads phase, before any write.
...
if (notif) t.set(notif.ref, notif.data); // the one additive write
```
The plan forbids any other change to these routes. Tests prove the existing write set is unchanged except for the added notification document.

### 5.4 New server invariants
- **SI-14 (M6.1):** report endpoints are server-side and role-scoped: an admin never receives superadmin-only sections; a client's report only ever describes the caller, by token uid.
- **SI-15 (M6.2, Rev 3):** consent is checked **when a notification is queued and again immediately before every send attempt, including retries**; a message whose recipient has opted out, switched the category off, has no valid phone, or whose event is disabled is marked `skipped` and is **never** passed to the provider; messages older than 24 hours expire unsent; the outbox stores no phone number; a notification never blocks, delays or rolls back a money transaction; message params carry no address or bank data.
- **SI-16 (M6.2):** provider secrets never leave the server; dev sends only to allowlisted numbers.
- **SI-17 (M6.2):** the scanner never stores images, enforces its quota on the server, accepts only validated image types and sizes, and recommends only catalogue products from the superadmin's mapping.
- **SI-18 (M6.1, Rev 9):** an invite created by a client always has role client, sponsor = the creator, and counts toward that client's limit of 20 open invites; sign-up through any invite stays the unchanged, rules-checked flow.

---

## 6. Tests (node Vitest, no DOM stack)

### M6.1
| File | Covers |
|---|---|
| `tests/m61.report-range.test.ts` | Presets in IST at day boundaries (e.g. 23:30 IST vs 18:00 UTC), 366-day cap, granularity defaults, Monday weeks, month buckets across year end |
| `tests/m61.report-metrics.test.ts` | Every §2 definition on fixtures incl. refunded, cancelled, failed, pending orders; AOV with zero orders; integer paise only |
| `tests/m61.csv.test.ts` | Quoting, BOM, formula-injection guard, paise → rupees text (1010 → "10.10", 5 → "0.05") |
| `tests/m61.admin-reports.api.test.ts` | Admin vs superadmin sections (SI-14), 403 for a client and a suspended admin, 422 over the cap, 500 (not zeros) on a failed query, IST bucketing end to end on the emulator |
| `tests/m61.me-reports.api.test.ts` | Caller-only data (a `uid` parameter is ignored), team aggregates per level with no names, traversal caps |
| `tests/m61.pagination.api.test.ts` | Each paged list: first page, next page, last page, invalid cursor → 400, filters + paging, limit cap; Orders filters with paging; Invites admin scope with no post-limit filter |
| `tests/m61.admin-users-paging.api.test.ts` (Rev 3) | Browse in document-id order; an **admin's** pages contain only in-scope clients and are full when enough exist (out-of-scope users interleaved in the fixtures); scan cap returns a short page with a valid `nextCursor` and the next page continues correctly; `sponsorName` resolved for every row, including a sponsor who is not on the same page |
| `tests/m61.admin-users-search.api.test.ts` (Rev 3) | Search finds a user who is **not on page 1** (by name, by email, case-insensitively, by exact uid); admin scope applied to results; `q` < 2 → 400; > 50 matches → 50 + `more: true`; > 10,000 users → `422 SEARCH_TOO_BROAD` without scanning; **sponsor picker** query (`role=client&exclude=target`) finds a client who is not on page 1 and never returns the target |
| `tests/m61.downline-count.api.test.ts` (Rev 3) | Correct count for a user whose downline is not on the loaded page; zero; superadmin-only (admin/client/suspended → 403) |
| `tests/m61.admin-payouts-filter.api.test.ts` (Rev 3) | `status=requested` returns an **old** request that is not among the 25 newest payouts; every status filter pages correctly; per-status totals from `count()`; invalid status → 400 |
| `tests/m61.release-due-paging.test.ts` | Fallback paging releases the same set as before on fixtures; `remaining` correct; delivery path calls unchanged |
| `tests/m51b.indexes.test.ts` (additive) | New indexes |
| **Existing** | All pass **unchanged** (815 at v0.3.5). |

### M6.2 (detailed at C0)
Opt-in/opt-out; outbox written atomically and only with consent; **send-time consent (Rev 3):** the sequence opt in → queued → opt out → processed ends `skipped/opted_out` with **zero** provider calls; opting out between two retries stops the retry; `category_off`, `event_disabled` and `no_phone` each skip with zero provider calls; a changed phone number is the one used at send time; a message older than 24 h becomes `expired` with zero provider calls; a non-allowlisted number becomes `suppressed`; two concurrent senders cannot both send one message (lease); each approved route's write set unchanged apart from the notification; idempotent ids; sender retries; allowlist suppression; template params contain no PII beyond the allowed fields; refund request lifecycle; scanner quota race (two concurrent scans at the limit), magic-byte validation, schema validation of provider output, mapping-only products, no image persisted; rules deny-all blocks.

---

## 7. Docs
- **ARCHITECTURE:** a Reports section (endpoints, metric definitions, IST, caps, role scoping), SI-14…SI-17, pagination contract, new indexes; M6.2: Notifications (outbox, consent, provider adapter, events), Refund requests, Crop Scanner (flow, provider, data stored, quota, disclaimer); §7 "AI Crop Scanner & WhatsApp" rewritten from "future" to the real design.
- **PROJECT_STATUS:** M6.1 / M6.2 progress, roadmap, owner steps (index deploys; Meta setup; env variables by name only).
- **`audit/M6.1_PROGRESS.md`, `audit/M6.1_CHANGELOG.md`, `audit/M6.2_PROGRESS.md`, `audit/M6.2_CHANGELOG.md`**, this plan.

## 8. Versions
M6.1: `npm version 0.4.0 --no-git-tag-version`; tag `v0.4.0` on a `--no-ff` merge into `master` after the owner's QA. M6.2: `0.4.1` / `v0.4.1`, same procedure (Q9a).

---

## 9. Batches

### M6.1
| Batch | Contents | Acceptance |
|---|---|---|
| **B0** | Plan (with owner answers) and `audit/M6.1_PROGRESS.md` committed on `m6.1`; implementer verifies §1A against the code and reports any mismatch | Committed; §1A confirmed or deviations reported |
| **B1** | R1 pure modules (`lib/reports/range.ts`, `metrics.ts`, `csv.ts`) + tests, and `audit/M6.1_UX.md` (UX spec for charts, `/admin/reports` and `/store/reports`) for owner approval | Pure modules fully tested; UX spec submitted for owner approval |
| **B2** | R2: admin reports API + required indexes in `firestore.indexes.json` | SI-14 tests pass; no zeros on failure; index list reported |
| **B3** | Chart components (after UX approval) + R3 `/admin/reports` page, CSV, print view, nav | Page works on the emulator for admin and superadmin; tokens only; charts render in both themes with a table alternative |
| **B4** | **Owner smoke check on dev:** open `/admin/reports` as superadmin and as admin; every section loads with no `INDEX_REQUIRED`; screenshots of anything wrong. **Record (owner, 2026-10-01): PASS** — superadmin: KPIs and all 8 sections load, including Money flows (Commissions, Payouts, Rewards); admin + client account: only the KPIs and the 5 operational sections, no Money flows; period changes: every section reloads, no "Couldn't load", no index errors; data: "Orders 8" for the last 30 days matches `/admin/orders`; light, dark and 393px mobile reviewed from screenshots (polish items a–i, fixed in B5) | **Met** (2026-10-01) |
| **B5** | R4 + R5: client reports API and `/store/reports` page, per the approved UX spec | Caller-only proven; team aggregates without names |
| **B5b** | **Owner:** deploy the B5 indexes to dev, then smoke-check `/store/reports` as a client. **Record (owner, dev, 2026-10-02): PASS** — the three indexes deployed and Enabled; `/store/reports` as a client with sales and no downline: every section loads, "Commission earned … all available", Team says "You have no team members yet.", period changes reload; the `/admin/reports` fixes a–i all confirmed. The hidden-level display was not seen on screen (no downline on that account); it is covered by tests and goes into the B7 QA checklist | **Met** (2026-10-02) |
| **B6** | R6 (Rev 3): I-42 pagination for Orders, Invites, Payouts (server-side status filter) and Users (server-side browse with in-query admin scope, search endpoint, sponsor picker on search, downline-count endpoint) + release-due fallback paging (+ the `payouts (status, createdAt desc)` index; owner deploys in B6b) | Lists page correctly; search and the sponsor picker find off-page users; the downline count is correct; the "requested" queue shows older requests; admin pages contain only in-scope users; release-due set unchanged on fixtures |
| **B6b** | **Owner:** deploy the B6 indexes (`payouts (status, createdAt desc)`, `orders (status, deliveryStatus, updatedAt)`, plus the two `dataStartDate` indexes, D47) to dev, then check the lists. **Record (owner, dev, 2026-10-02): PASS** — the 4 indexes deployed and Enabled; Load more and "That's everything" work on Orders, Users, Payouts and Invites; Users search and the sponsor picker find users who aren't on the first page; the downline count shows; the payout tabs show counts; "Release now" works; the KPI tiles say "no earlier data" | **Met** (2026-10-02) |
| **B6c** | R8 (Rev 9): client invites (`/api/me/invites` create, list, revoke; the limit of 20 open invites; `/store/invites`) plus the admin sponsor choice on client invites (option C), + the two `invites` indexes | SI-18 proven; the end-to-end sign-up through a client invite passes on the emulator with the unchanged rules; a revoked token can't sign up; no change to `firestore.rules`, `app/invite/**` or the sign-up flow |
| **B6d** | **Owner check on dev:** deploy the B6c indexes; a client creates an invite, a new user signs up through it, and the new user's sponsor is that client; a revoked invite's link no longer works; an admin creates a client invite with a chosen sponsor and a user signs up through it. **Record (owner, dev, 2026-10-02): PASS on steps 2–6** — the client sees "0 of 20" and creates and copies a link; sign-up through it gives the right sponsor and the invite shows "Joined"; a revoked link is refused; an admin client invite with a chosen sponsor signs up with that sponsor. Step 7 (WhatsApp share on a phone) **deferred to M7**: a phone can't open localhost, so it needs the hosted site | **Met** (2026-10-02; step 7 deferred to M7) |
| **B7a** | The D66 fix; phone login removed (`app/login/page.tsx`, Rev 10 exception) and its README row; docs (§7), version `0.4.0`, regression checks (§10 1–6; check 6 is the branch archive, the tag archive is B7b), `audit/M6.1_CHANGELOG.md`, owner QA checklist (short form), branch archive. No merge, no tag | All checks green. **Met** (2026-10-02; archive `b3073c6`) |
| **B7a-2** | D80: the forgot-password phone tab and its mock code step removed (auth-freeze exception, `app/forgot-password/page.tsx` only); D81: two comments corrected | **Met** (2026-10-03; archive `cc437ba`) |
| **Owner QA** | "M6.1 owner QA (dev)", 19 checks, after the D66 indexes and the Phone provider switch-off | **Met** (owner, dev, 2026-10-03: 19 of 19 passed) |
| **B7b** | After owner QA: merge `--no-ff`, tag `v0.4.0`, checkpoint archive, record; owner makes a new git bundle | Tag verified; archive verified |

### M6.2 (provisional)
| Batch | Contents |
|---|---|
| **C0** | Plan Rev (M6.2 answers); **spike:** verify current Meta Cloud API terms, test-number limits and pricing; run 10–15 owner crop photos through the two AI candidates (Q20) and report accuracy, language quality, latency and cost per scan — throwaway script, nothing committed except the findings |
| **C1** | **Owner:** create the Meta developer app, WhatsApp test number, recipient test numbers; submit templates (Q16) for approval; put tokens in `.env.local` (names given by C0) |
| **C2** | W1 preferences + consent; W3 sender with mock and Meta adapters; `/admin/notifications`; rules blocks |
| **C3** | W2 outbox writes in the approved routes (Q14a), each proven by tests; post-commit delivery |
| **C4** | W4 buyer refund requests |
| **C5** | S1 + S3 scanner API, quota, mapping settings |
| **C6** | S2 scanner UI and history |
| **C7a / C7b** | Docs, `0.4.1`, checks, changelog, owner QA (including real WhatsApp messages to the owner's test phone), merge, tag `v0.4.1`, archive |

---

## 10. Regression checks (M6.1 at B7a; M6.2 at C7a)
1. tsc, build, lint 0/0, `npm test` all pass; no existing assertion changed.
2. **Unchanged since the part's baseline:** the §4 protected set (M6.1: including every money route except the release-due fallback paging; M6.2: except the approved one-line outbox writes, shown as a diff).
3. Rules: M6.1 none changed; M6.2 only the new blocks; every existing rules test passes.
4. The fixture audit reproduces from a clean clone (anomaly → BLOCKED; clean → PASS).
5. Versions: all three fields read the part's version.
6. Archive from the tag with checks (a)–(e).
7. M6.2 only: `git grep` shows no provider token or key pattern anywhere in the repository; the archive's hard gate passes.

## 11. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Reports slow or expensive as data grows | Aggregations for totals, projected reads, 366-day and document caps with a clear "narrow the range"; rollups planned for M7 |
| Wrong day boundaries (UTC vs IST) | All bucketing in IST, pinned by boundary tests |
| A report leaks data across roles or users | SI-14: role-scoped sections, caller-only client endpoint, tests for every role |
| Notification code breaks a money transaction | Outbox write is the only change; sending happens after commit; failures stay in the outbox |
| Messaging real people from dev | Dev allowlist; everything else `suppressed` |
| A user opts out after a message was queued | Send-time consent check on every attempt (Rev 3): `skipped`, never sent |
| Pagination makes search, sponsor choice or the payout queue miss records | Rev 3: server-side search, server-side payout status filter, server-side downline count; tests prove off-page records are found |
| AI gives wrong or harmful advice | Strict output schema, category-only output, products from the owner's mapping, permanent advisory disclaimer, "consult an agronomist" guidance |
| AI/API costs run away | Per-user daily quota on the server; on/off switch; spike measures cost per scan before build |
| Privacy of photos | Not stored (Q21a) |

## 12. Left after M6
- **M7:** production (as already planned), scheduled sender and auto-release, WhatsApp production number and templates, WhatsApp photo intake (Q25), post-delivery refunds, Razorpay refunds and webhooks.
- **Carried from M6.1 (Rev 10):**
  - **WhatsApp share check on the hosted site** (B6d step 7: a phone can't open localhost).
  - **Optional: phone login linked to existing accounts** (phone OTP login removed in B7a).
  - **D13:** the `users` create rule should enforce `createdAt == request.time`.
  - **D49:** invites stored with an explicit `role: null` are invisible to plain admins; set their `role` to `"client"` (or retire them), next to audit A9.
  - **Report rollups**, if data grows past the on-demand caps (Q4b).
- **M6.2, first batch (D93, deferred by the owner 2026-10-03):** give the `m61.me-reports` case "more than 30 sellers are queried in batches" a 30-second timeout (as D60), no assertion change — it timed out once under full parallel emulator load in B7a-2.

## 13. Revision log
| Rev | Change |
|---|---|
| 1 | Initial M6 plan, split into M6.1 (Reports & Analytics) and M6.2 (WhatsApp & Crop Scanner) by the owner's decision; v0.3.5 code review (§1A). |
| 2 | Owner answers for M6.1 recorded: Q1–Q10 all (a). M6.1 approved; the release-due fallback-paging exception granted. M6.2 questions (Q11–Q25) stay open until C0. |
| 3 | **Plan-only revision after the owner's review (2026-10-01).** (1) R6 rewritten: the v0.3.5 Users and Payouts pages filter in the browser, so paging alone would break search, the sponsor picker, the downline warning, sponsor names and the "requested" payout queue; the owner approved the full fix — server-side Users browse with in-query admin scope, a Users search endpoint, the sponsor picker on that endpoint, a server-side downline count, server-side Payouts status filtering (new index `payouts (status, createdAt desc)`), Orders/Invites as proposed — with tests. (2) §0 item 6 now defines archive checks (a)–(e) in full; check (b) excludes every repository binary extension (`*.ico *.png *.jpg *.gif *.webp *.woff *.woff2`). (3) W2/W3/SI-15: consent, settings and phone re-checked before every send attempt including retries; `skipped` with a reason and no provider call; no phone stored in the outbox; 24-hour expiry and allowlist suppression kept; claim lease against double sends. Owner decisions recorded in §3. |
| 4 | **Plan-only revision after B0 (2026-10-01).** (1) §1A F2 corrected (D1): neither orders nor purchases carry a payment timestamp; `Purchase.paidAt` is never written; M6.1 dates orders by `createdAt` (Q3a). (2) §5.1 R7 (D3): adds `orders (status, deliveryStatus, updatedAt)` for the paged release-due fallback (B6) and lists the B0 expected index set, each confirmed when its batch builds the query. (3) §5.1 R6 Payouts (D4): the **All** tab — no status filter, paged by `createdAt desc`, total from `count()`. (4) §2 Reward unlocks: counted by `rewardUnlocks.unlockedAt` (`lib/wallet-server.ts:139`); the "if none" fallback dropped. (5) UX approval step, per the owner's standing rule that a written UX strategy is approved before any UI code: B1 = R1 pure modules + tests + `audit/M6.1_UX.md` for approval; chart components move to B3 (after approval); B5 follows the approved spec. §3 notes D2 and D5 as pending owner decisions before B6. |
| 5 | **Plan-only revision after B1 (2026-10-01).** (1) §3: D2 approved (existing response keys + `nextCursor`; additive mock methods only in the four named test files, no assertion change) and D5 approved (server-side `sponsorName` shown to admins), replacing the Rev 4 "pending" note. (2) §3: the UX spec `audit/M6.1_UX.md` approved with five changes — team privacy below **3** members, sections fetched and failing independently, "On this page" links above 4 sections, KPI values stepping down at 320px, the "incl. ₹… pending" subtext on the client's commission tile. (3) §5.1 R2: one section per request (`?section=&from=&to=&g=`), sections requested in parallel, a new `summary` section (this period's and the previous period's KPIs with the change); an unknown section is 400, a superadmin-only section asked by an admin 403. (4) §5.1 R4: the team privacy rule (`teamSalesPaise: null`, `hidden: "too_few_members"`). |
| 6 | **Plan-only revision after B2 (2026-10-01).** (1) §3: the D12 decision — keep the 3-member rule with the team total leaving out hidden levels; `/store/commissions` unchanged (per-order commission visibility is inherent to the commission model). (2) §5.1 R6 (D19): each list endpoint keeps its current response key and adds `nextCursor` (D2), replacing `{ items, nextCursor }`. (3) §5.1 R7 and §9: R2 needed no new index (D14); B4 becomes the owner's smoke check of `/admin/reports` on dev as superadmin and admin; the B6 indexes are deployed in the new owner step B6b. (4) §12: M7 note — the `users` create rule should enforce `createdAt == request.time` (D13). |
| 7 | **Plan-only revision after B4 (2026-10-01).** (1) §9 B4: the owner's smoke check on dev recorded — PASS for superadmin and admin, period changes, data matching `/admin/orders`, light/dark/393px reviewed — and marked met; the screenshots gave the B3 polish items a–i, fixed in B5 together with D22 (j). (2) §9: new owner step **B5b** — deploy the B5 indexes to dev, then smoke-check `/store/reports` as a client. (3) §9 B6 (D29): "owner deploys it if B4 didn't" replaced by "owner deploys in B6b". |
| 8 | **Plan-only revision after B5 (2026-10-02).** (1) §9 B5b: the owner's record — indexes deployed and Enabled; `/store/reports` as a client loads every section; the `/admin/reports` fixes a–i confirmed; the hidden-level display moved to the B7 QA checklist — marked met. (2) §5.1 R6: the B6 UI spec (Load more, reload-from-page-1 after an action, Users search, the sponsor picker, the downline warning, payout tabs with counts). (3) §5.1 R6: the release-due fallback query adds `updatedAt <= cutoff` (index `orders (status, deliveryStatus, updatedAt)`), so it reads only old paid, shipped orders. |
| 9 | **Plan-only revision after B6 (2026-10-02).** (1) §9 B6b: the owner's record — the 4 indexes deployed and Enabled; Load more on every list; search and the sponsor picker find off-page users; the downline count, payout tab counts, "Release now" and the "no earlier data" KPI wording confirmed — marked met. (2) §3: D49 accepted (explicit-null-role invites stay invisible to plain admins) and the client-invites decisions (every active client may invite; client invites are always role client with the creator as sponsor; at most 20 open invites per client; option C: admins and superadmins may choose the sponsor of a client invite). (3) §5.1: new R8 "Client invites" (API, the limit and its concurrency note, the admin sponsor choice, indexes, UI); §5.4: new SI-18; §4 now reads SI-14 … SI-18. (4) §9: new B6c (client invites plus the admin sponsor choice) and B6d (the owner's sign-up check on dev). (5) §12: the D49 data fix in M7. |
| 10 | **Plan-only revision after B6c (2026-10-02).** (1) §9 B6d: the owner's record — PASS on steps 2–6; step 7 (WhatsApp share on a phone) deferred to M7 — marked met. (2) §3: the D66 fix (client invite list, count and revoke scoped to `createdBy == uid` and `sponsorId == uid`) and the owner's decision to remove phone login, with an auth-freeze exception for `app/login/page.tsx` only; the sign-up phone field stays. (3) §4: the authentication freeze records that exception. (4) §9 B7a: the scope (D66, phone login removal, docs, version, §10 checks, changelog, QA checklist, branch archive; no merge, no tag). (5) §12 rewritten: WhatsApp share check on the hosted site, optional phone login for existing accounts, D13, D49, report rollups. |
