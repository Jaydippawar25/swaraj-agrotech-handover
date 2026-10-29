# M5 Diagnosis Report

**Repo:** swaraj-agrotech · **Branch:** master · **Version:** `package.json` 0.3.0
**Stack verified:** Next.js 16.3.4 (App Router), React 19.2.8, Firebase 12.18 / firebase-admin 14.4, Tailwind v4
**Audit date:** 2026-09-23 · **Mode:** read-only (no source, test, config, rules or doc file was modified; only this report was created)

Labels: `CONFIRMED` = traced end-to-end (several also reproduced against the Firestore emulator) · `SUSPECTED` = strong signal, not fully traced.
Severity: `P0` security/money/data-integrity · `P1` broken feature or role flow · `P2` UX/broken UI/dead link · `P3` cleanup/over-engineering/stale.

---

## 1. Executive summary

1. **P0 — Any Admin can mint a Superadmin.** `POST /api/admin/invites` only blocks `role === "admin"` for non-superadmins; `role: "superadmin"` falls straight through and is written to the invite. `firestore.rules:81` then copies that value verbatim into `users.roles`. **Reproduced on the emulator:** an invite with `role:"superadmin"` lets the invitee self-create `roles:["superadmin"]`. Arbitrary strings (`"not_a_real_role"`) are accepted too. The real signup page wires it end-to-end (`app/invite/[token]/page.tsx:131`).
2. **P0 — Superadmin sponsor edits bypass every validation.** `firestore.rules:95-104` carefully forbids self-sponsorship and non-client sponsors, but `PATCH /api/admin/users/[uid]:80-85` writes `sponsorId` through the Admin SDK with **no checks at all** (rules do not apply to the Admin SDK). Self-sponsorship and A→B→A cycles are creatable, and a cycle makes the commission engine emit duplicate doc IDs for the same recipient, silently losing part of the pool.
3. **P0 — Roles are written with no allowlist.** `PATCH /api/admin/users/[uid]:56-77` stores whatever array it is given; the UI collects it from a free-text `prompt()` (`app/admin/users/page.tsx:163`). One typo ("clietn") silently strips a user's access.
4. **P1 — The Admin dashboard is dead on arrival.** `app/admin/page.tsx:54` runs an unconstrained `getDocs(collection(db,"orders"))`, which `firestore.rules:162` denies for admins. **Reproduced on the emulator.** The throw is caught at :76 and the entire dashboard renders "Couldn't load dashboard data." Separately, :62 reads a collection named `payoutRequests` that does not exist (it is `payouts`) and filters on `status === "pending"`, which is not a valid payout status — so that tile would read 0 even if the read were allowed.
5. **P1 — Four M5 pages have no shell and two have no guard.** `/wallet`, `/store/rewards`, `/admin/payouts`, `/admin/settings/rewards` never render `AppShell` — no sidebar, no nav, no way back. `/admin/payouts` and `/admin/settings/rewards` additionally have **no role check whatsoever**: any signed-in Client can load the admin UI (the APIs 403, so no data leaks, but `/admin/settings/rewards` then seeds a fake "Starter Badge" tier into the editor).
6. **P1 — Mobile users cannot reach their cart or order history.** Neither `/cart` nor `/orders` appears anywhere in `MobileNav` — not in the bottom bar, not in the drawer. The core buying flow is desktop-only.
7. **P1 — Suspension is nearly inert.** Only `checkout/init` and listing rules check `status`. A suspended user can still sign in, browse, cancel orders, mark deliveries and **request payouts** (`/api/payouts/request` has no status check).
8. **P1 — Payout idempotency keys are client-chosen and not namespaced by user.** `app/api/payouts/request/route.ts:29` builds the doc id as `req_${idempotencyKey}` with no uid, so one user can pre-claim or collide with another's payout id and receive a silent success.
9. **P1 — Production cannot take a single payment, by design.** `checkout/verify:44-51` fails closed with 501 outside mock mode. Deliberate (deferred to M7), but it means the entire money path is dev-only today — worth stating plainly before M5.1 scoping.
10. **P3 — The docs are actively misleading.** `PROJECT_STATUS.md` contains its Baseline Assessment **twice** with contradictory verdicts (lines 18-26 say Commission/Wallet/Rewards are "NOT IMPLEMENTED", lines 39-43 say they are complete). `IMPLEMENTATION_PLAN.md` still says "M4 — Next / M5 — Pending". `ARCHITECTURE.md:84` promises automatic commission reversal on cancellation; **no reversal code exists anywhere.**

**Tooling:** `tsc --noEmit` clean · `npm run build` succeeds · `npm run test:rules` **78/78 pass** · `npm run lint` **134 errors, 41 warnings** (120 × `no-explicit-any`).

---

## 2. Answers to Q1–Q16

### Q1. What dashboard does each role land on after login?

**Answer: all four role combinations land on `/`, the same client dashboard. Landing does not differ by role at all.**

- `app/login/page.tsx:57-60` — on `user && profile`, `router.replace("/")` unconditionally. No role branch. `CONFIRMED`
- `app/page.tsx` renders identical content for every role: four StatCards (wallet, pending commissions, my orders, units sold) plus Browse Products / View Cart / My Store buttons. There is no admin variant, no conditional section. An Admin or Superadmin lands on a buyer's dashboard and must self-navigate to `/admin`. `CONFIRMED`
- Logged-out user hitting any AppShell page → `AppShell.tsx:19-20` `router.replace("/login")`. `CONFIRMED`
- Authenticated but **no `users/{uid}` profile** → `AppShell.tsx:21-23` signs the user out and redirects to `/login?profile=missing`; `login/page.tsx:62-73` shows "No account profile found or disabled." `CONFIRMED`
- **`status: "suspended"` is never checked at login.** A suspended user has a profile, so they log in normally and reach the full app. See Q6/Q12. `CONFIRMED`

### Q2. Which nav items are visible to each role? (desktop vs mobile)

Full matrix in §3. Key points:

- Both navs compute admin visibility with `isAdmin(profile)` (`lib/roles.ts:3-5`), which is true for `admin` **or** `superadmin` — correct membership semantics. Superadmin extras use `profile?.roles?.includes("superadmin")` (`Sidebar.tsx:292`, `MobileNav.tsx:166`). `CONFIRMED`
- **"Seller Tools" is shown to everyone**, including an admin-only account with no `client` role (`Sidebar.tsx:267-274` — the block is unconditional). But `/store`, `/store/orders`, `/store/commissions` all guard on `roles.includes('client')` and bounce a non-client back to `/`. So a pure Admin sees five nav items that eject them. **Mismatch between nav visibility and page guards.** `CONFIRMED` · P2
- **`/settings` is shown to every role in both navs and the route does not exist** (`Sidebar.tsx:322`, `MobileNav.tsx:192`). Confirmed absent from the build manifest. Guaranteed 404. `CONFIRMED` · P2
- **`/styleguide` is shown to every role in the desktop sidebar** (`Sidebar.tsx:307`), ungated, and is a live route in the production build. `CONFIRMED` · P2
- **Desktop ≠ mobile.** MobileNav is missing `/cart`, `/orders` (both entirely absent) and `/styleguide`; the bottom bar carries only Home, Products, [Admin], More. `CONFIRMED` · P1

### Q3. Implemented backend with no UI entry point?

- **`POST /api/orders/recover-commissions` has zero callers.** Grepped every `.tsx` in `app/` and `components/`; it is the only orphan API. Fully implemented (96 lines, idempotent, uses the stored `commissionSnapshot`) and reachable only with a hand-crafted request. `CONFIRMED` · P2
- **`GET /api/admin/rewards-config`** is called only by `/admin/settings/rewards`, which is itself unreachable from any nav for a non-superadmin and unguarded for everyone — see Q5.
- **`bankRef` on payouts** is accepted by `admin/payouts/process/route.ts:63` but no UI ever sends it, and **no screen anywhere collects a bank account**. The TopBar "Bank details" item is a dead `#bank` anchor (`TopBar.tsx:157`). Money is "paid out" to a destination the system never captures. `CONFIRMED` · P1
- **`rewardUnlocks` collection** is written by `lib/wallet-server.ts:106-111,125-135` but has **no `match` block in `firestore.rules`**, so it falls to the catch-all deny at :199 — no client can ever read it — and no UI queries it. Write-only dead data. `CONFIRMED` · P2
- **`Order.sponsorId` / `ProductListing.sponsorId`** are snapshotted at `checkout/init:98` and `store/page.tsx:143`, but the commission engine re-resolves the chain from live `users.sponsorId` (`commission-server.ts:29`) and never reads either field. `CONFIRMED` · P3
- No GET on `/api/admin/commission-config` (POST only); the page reads `settings/commission` directly via client SDK (`admin/commission/page.tsx:41-42`), which rules permit to any signed-in user. Works, but asymmetric.

### Q4. UI links pointing at nonexistent or incomplete routes?

| Link | Source | Target status |
|---|---|---|
| `/settings` | `Sidebar.tsx:322`, `MobileNav.tsx:192` | **Does not exist** — absent from build output. 404. `CONFIRMED` |
| `#profile` | `TopBar.tsx:150` | Dead anchor, no handler, no page. `CONFIRMED` |
| `#bank` | `TopBar.tsx:157` | Dead anchor. Especially damaging — payouts need bank details. `CONFIRMED` |
| `/styleguide` | `Sidebar.tsx:307` | Exists, but is a dev artifact shipped in production nav. `CONFIRMED` |

All other nav targets resolve to real routes (verified against the `npm run build` route manifest). No "coming soon" placeholder pages exist — grep for `coming soon`/`TODO`/`Lorem` found nothing in `app/`, `components/`, `lib/` beyond intentional mock-payment identifiers.

### Q5. Can a user reach another role's route by typing the URL?

Checked each admin page individually — **they do not share a guard.**

| Route | Guard | What a Client typing the URL sees |
|---|---|---|
| `/admin` | client-side `useEffect` → `router.replace("/")` (`admin/page.tsx:24-25`), plus a render-time bail at :87 | Skeleton, then redirect. Data effect is gated (:31), so nothing leaks. `CONFIRMED` |
| `/admin/products` | same pattern (`:48-49`, `:85`) | Skeleton, then redirect. `CONFIRMED` |
| `/admin/orders` | same (`:21-22`) | Redirect. `CONFIRMED` |
| `/admin/users` | same (`:22-24`) | Redirect. `CONFIRMED` |
| `/admin/invites` | same (`:22-25`), returns `null` at :97 | Redirect. `CONFIRMED` |
| `/admin/commission` | superadmin-only (`:31-32`) | Redirect. `CONFIRMED` |
| **`/admin/payouts`** | **NONE** | **Page renders fully.** Only `if (!user) return "Unauthorized"` (`:59`). API 403s, `data.payouts` is undefined, so an empty "Manage Payouts" table renders with no error message. No AppShell, so no nav either. `CONFIRMED` · P1 |
| **`/admin/settings/rewards`** | **NONE** | **Page renders fully.** API 403s → `data.config` undefined → `:29` seeds a fabricated tier `{id:"t1", requiredUnitsSold:10, name:"Starter Badge"}` into the editor. `CONFIRMED` · P1 |

**Every guard is client-side only.** There is no `proxy.ts` and no `middleware.ts` in the repo. Per the bundled Next 16 docs (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/middleware.md`), `middleware.js` is **deprecated in Next 16 and renamed to `proxy.js`** — so the correct file for this version would be `proxy.ts` at the project root. Neither exists, so no request is intercepted server-side. All page JS ships to the browser regardless of role.

### Q6. Is authorization enforced server-side, or only by UI visibility?

**Three distinct layers, and they do not agree.**

**(a) Page guards — UX only.** All client-side (Q5). They prevent rendering, never data access.

**(b) API guards — real, and the only thing protecting privileged writes.** Every route verifies the Firebase ID token *before* any read/write, then re-reads the caller's `users/{uid}` doc for roles (never trusting a claim in the token). Pattern is consistent:

| API | Method | Check | Location | Verdict |
|---|---|---|---|---|
| `admin/users` | GET | `roles.includes("admin"\|"superadmin")`; admins get clients only | `:26-30`, `:37-42` | OK |
| `admin/users/[uid]` | PATCH | admin+; blocks admin→admin and admin→superadmin; roles/sponsor superadmin-only | `:26-46`, `:57`, `:81` | **Role values unvalidated; sponsor unvalidated** — P0 |
| `admin/invites` | GET/POST | admin+; POST blocks `"admin"` for non-superadmin | `:69-78` | **`"superadmin"` not blocked** — P0 |
| `admin/invites/[token]` | DELETE | admin+; blocks admin deleting admin invites | `:24-40` | OK |
| `admin/orders` | GET | admin+ | `:26-28` | OK (no pagination) |
| `admin/payouts` | GET | admin+ | `:27-29` | OK |
| `admin/payouts/process` | POST | **admin+** | `:26-28` | **Docs say Superadmin-only** — see Q13 |
| `admin/commission-config` | POST | superadmin only | `:21-23` | OK |
| `admin/rewards-config` | GET/POST | superadmin only | `:21-23`, `:54-56` | OK |
| `checkout/init` | POST | token + `status === "active"` | `:14-18`, `:49-51` | OK |
| `checkout/verify` | POST | token + `buyerId === uid` inside txn | `:63-65` | OK; 501 outside mock |
| `orders/cancel` | POST | buyer or seller | `:40-42` | **No admin path** |
| `orders/update-delivery` | POST | seller or admin+, inside txn | `:46-61` | OK (but see Q12) |
| `orders/recover-commissions` | POST | seller or superadmin | `:37-42` | OK |
| `payouts/request` | POST | token; own wallet only | `:18`, `:38` | **No `status` check; key not namespaced** |

**(c) Firestore rules — the backstop for direct client-SDK access.** Strong on money: `commissions`, `wallets`, `walletTransactions`, `payouts`, `rewardProgress`, `rewardTransactions` are all read-own / write-never (`:170-193`); `orders` and `purchases` are `create/update/delete: if false` (`:155-166`); `settings` is `write: if false` (`:196`). Catch-all deny at `:199`.

**The gaps in (c):**
- `users` `list: if false` (`:77`) — so the admin user list *must* go through the API. It does. Fine.
- `orders` `list` (`:162`) omits admins — this is exactly what breaks `/admin/page.tsx:54`. **Reproduced.**
- `settings/{docId}` `read: if isSignedIn()` (`:195`) — every signed-in user can read the full commission configuration (percentages and splits). Probably acceptable, worth a decision. P3.
- `invites/{token}` `get: if true` (`:127`) — unauthenticated read of any invite by token. Token is 16 random bytes (`admin/invites/route.ts:81`), so it is a bearer secret and not enumerable, but the doc exposes `sponsorId`, `sponsorName`, `createdBy`, `role`. P3.
- `rewardUnlocks` has **no rule block at all** → permanently unreadable (Q3).
- `users/{uid}/addresses` update (`:121-122`) uses `hasAny` rather than `hasOnly`, so a user can add arbitrary fields to their own address docs. Low impact (own subtree). P3.

**Critical framing for M5.1: the Admin SDK bypasses rules entirely.** Every careful invariant in `firestore.rules` (sponsor validation at :95-104, the `users` key allowlist at :83-85) is enforced *only* against direct client-SDK writes. The API routes write with elevated credentials and re-implement none of it. That is the root cause of findings 2 and 3.

### Q7. How are multi-role accounts handled?

**Consistently, and correctly — membership everywhere, no `roles[0]`, no equality comparisons.** Grepped for `roles[0]` and `roles ===`: zero hits.

- `lib/roles.ts:3-5` `isAdmin` uses `.some(r => r === "admin" || r === "superadmin")`; `:7-9` `isSuperadmin` uses `.includes`. `CONFIRMED`
- Rules use `roles.hasAny([...])` throughout (`:9`, `:14`, `:51`, `:66`, `:101`). `CONFIRMED`
- APIs use `.includes()` (e.g. `admin/users/route.ts:25-26`). `CONFIRMED`
- `firestore.rules:126-131` is explicitly tested for the Admin+Client case (`tests/firestore.rules.test.ts:126` "L3. Admin+Client user CAN create listing" — passes).
- **Does Admin+Client see both workspaces? Yes.** Sidebar renders base + Seller Tools + Admin sections together, and all `/store/*` guards test `roles.includes('client')`, which passes. `CONFIRMED`
- **One real inconsistency:** the rules give `productListings` create/update to any user whose roles contain `client` (`:51`, `:66`), but `TopBar.tsx:45-48` displays a single `roleLabel` with superadmin > admin > (implicitly client) precedence — an Admin+Client is labelled just "Admin". Cosmetic only. P3.
- **The escalation in Q9 is what actually breaks the role model**, not multi-role handling.

### Q8. Can an Admin create Client invites?

**Yes.** UI `app/admin/invites/page.tsx:52-62` → `POST /api/admin/invites` → `route.ts:74` defaults `role` to `"client"`; `:76-78` permits it for any admin. Invite doc is written at `:87-97`.

- **Which roles can an Admin invite?** By UI: `client` only — the `admin` button is rendered only for superadmins (`:108-109`). By API: `client`, **and `superadmin`** (Q9). `CONFIRMED`
- **Who becomes the sponsor?** The inviting admin: `sponsorId: callerUid` (`:89`), and `createdBy: callerUid` (`:91`). Rules pin both at user creation (`firestore.rules:92-93`). So **an Admin who invites a Client becomes that Client's sponsor** and therefore sits in their commission chain (`commission-server.ts:29` walks `sponsorId` regardless of role). Whether an Admin should earn commission is a business question the code answers silently. `CONFIRMED` · P1 (policy)

### Q9. Can a Superadmin create Admin and Client invites? Can anyone escalate?

**Superadmin can create both** — `route.ts:76-78` only gates `"admin"` behind `isSuperadmin`.

**Escalation: YES. This is the P0.**

```
app/api/admin/invites/route.ts:74   const requestedRole = body.role || "client";
                             :76   if (requestedRole === "admin" && !isSuperadmin) → 403
                             :94   role: requestedRole        // no allowlist, no else
```

`"superadmin"` is not `"admin"`, so the guard does not fire. The value is written verbatim. Then:

```
firestore.rules:81  request.resource.data.roles ==
                      [get(.../invites/$(token)).data.get('role', 'client')]
```

The rule requires `roles` to *equal* the invite's role — it never constrains what that value may be.

**Reproduced against the Firestore emulator** (probe run outside the repo; no project file touched):

```
PROBE: invite role copied verbatim into users.roles?
        -> stored roles = ["superadmin"]
  PASS  invite role='superadmin' -> invitee self-creates a SUPERADMIN profile
  PASS  invite role='not_a_real_role' -> arbitrary role string accepted
  PASS  CONTROL: roles disagreeing with a client invite are rejected
  3 passed, 0 failed
```

The control confirms the invite's `role` field is the *only* gate. The real signup page completes the chain: `app/invite/[token]/page.tsx:131` writes `roles: [currentInvite.role || "client"]`. **Full path: any Admin → one crafted POST → redeem (or hand the link to an accomplice) → Superadmin.** `CONFIRMED` · P0

Secondary: arbitrary role strings are accepted, so a malformed invite can create a user who matches no role check anywhere and is locked out of everything.

### Q10. Can a Superadmin manage Admins and Clients and assign/remove roles?

**Actions that exist** (all via `PATCH /api/admin/users/[uid]`, UI at `app/admin/users/page.tsx`):

| Action | UI | API | Who | Notes |
|---|---|---|---|---|
| View users | table `:130+` | `GET /api/admin/users` | admin+ | Admin sees clients only (`route.ts:37-42`) |
| Suspend / activate | button `:155` | `body.status` `:51-53` | admin+ | Writes `status`, but almost nothing reads it — Q12 |
| Change roles | `prompt()` `:163` | `body.roles` `:56-77` | superadmin only | **No allowlist** — P0 |
| Change sponsor | `prompt()` `:171` | `body.sponsorId` `:80-85` | superadmin only | **No validation** — P0 |
| Delete user | — | — | — | **Missing.** `firestore.rules:106` `delete: if false`; no API. |

**What is missing:** no user detail view, no create-user-directly, no delete/deactivate-auth, no audit log of role or sponsor changes, no bank-details management, no network/downline view (still listed as missing in `PROJECT_STATUS.md:46` — accurate).

- **Can an Admin modify a Superadmin?** No — `route.ts:41-43` returns 403. An Admin also cannot modify another Admin (`:44-46`), including themselves. `CONFIRMED`
- **Can someone remove their own last superadmin role?** No. `:63-65` refuses to *assign* superadmin to a non-superadmin, and `:68-71` force-re-adds `superadmin` if the target already had it. The UI additionally hides the Roles button for superadmin rows (`page.tsx:160`). The invariant holds — but via a quirk: superadmin can never be removed from *anyone*, so a compromised superadmin (Q9) is permanent. `CONFIRMED` · P1
- `:88` writes an `updatedAt` field that is absent from `UserProfile` (`lib/types.ts:3-14`) and from the rules' key allowlist (`:83-85`). Admin SDK bypasses the rule, so it succeeds and drifts the document shape. P3.

### Q11. Who can modify sponsor relationships?

**Docs (`ARCHITECTURE.md:120`, `IMPLEMENTATION_PLAN.md:40`) say Superadmin only. Both enforcement layers agree on *who*; only the rules agree on *what*.**

- **UI:** exists — `app/admin/users/page.tsx:90-108`, superadmin-gated at `:92` and `:160`. It is a raw `prompt("Enter new Sponsor UID")`. `CONFIRMED`
- **Rules (`firestore.rules:95-104`):** superadmin only; `hasOnly(['sponsorId'])`; new sponsor must exist, must have the `client` role, and **must not be the user themselves** (`:102`). Covered by passing tests 1-5 in `tests/firestore.rules.test.ts:52-91`.
- **API (`admin/users/[uid]/route.ts:80-85`):** superadmin only — **and then writes the value with zero validation.** No existence check, no client-role check, no self-check, no cycle check.

Since the API uses the Admin SDK, the rules never run. **The rule-level protections are unreachable on the only path the product actually uses.**

- **Self-sponsorship:** preventable by rules, **not prevented** by the API. `CONFIRMED` · P0
- **Cycles (A→B→A):** **prevented by neither.** `CONFIRMED` · P0

Cycle impact on money: `resolveSponsorChain` (`commission-server.ts:17-30`) walks up to 5 hops with no visited-set, so A→B→A yields `[A,B,A,B,A]`. `generatePendingCommissionsForOrders:68` then builds `comm_${orderId}_${recipientId}` — **the same doc id three times for A**. The existence check at `:72` reads pre-transaction state, so all three are queued, and `t.set` on the same ref means last-write-wins: A receives one share instead of three, and the pool is silently under-distributed. The engine's own conservation invariant (`tests/m4.integration.test.ts:85` "enforces exact paise conservation") is violated at the composition level, which the unit test cannot see. `CONFIRMED` · P0

### Q12. Order-management capabilities by role

| Action | Buyer (Client) | Seller (Client) | Admin | Superadmin | Enforced in | UI? |
|---|---|---|---|---|---|---|
| View own order | ✅ | ✅ | ✅ (`get`) | ✅ | `firestore.rules:161` | `/orders`, `/orders/[id]`, `/store/orders` |
| List all orders | ❌ | ❌ | ✅ **API only** | ✅ API only | `rules:162` denies admin `list`; `api/admin/orders` allows | `/admin/orders` |
| Cancel order | ✅ pending only | ✅ pending only | ❌ **no path** | ❌ **no path** | `api/orders/cancel:40-42` + `order-transitions.ts:31-44` | `/orders` `:121` |
| Mark paid | ❌ | ❌ | ❌ | ❌ | see below | — |
| Mark shipped | ❌ | ✅ | ✅ | ✅ | `api/orders/update-delivery:46-61` | `/store/orders`, `/admin/orders` |
| Mark delivered (**releases commission + rewards**) | ❌ | ✅ | ✅ | ✅ | same | same |
| Recover commissions | ❌ | ✅ own | ❌ | ✅ | `api/orders/recover-commissions:37-42` | **none** |
| Refund | — | — | — | — | **not implemented anywhere** | — |
| Request payout | ✅ | ✅ | ✅ | ✅ | `api/payouts/request` | `/wallet` |
| Approve/reject/complete payout | ❌ | ❌ | ✅ | ✅ | `api/admin/payouts/process:26-28` | `/admin/payouts` |

**Can an ordinary Client mark an order paid?** (`WORKFLOW.md:27` requires "never", enforced in rules not just UI.)

- **Rules: compliant.** `orders` and `purchases` are `update: if false` (`:156`, `:165`). Tested at `tests/firestore.rules.test.ts:156,193` and `tests/m4.commission.lifecycle.test.ts:77` — all pass. `CONFIRMED`
- **API: compliant in production.** The only path to `status:"paid"` is `checkout/verify`, which requires `isMockMode = !isProduction && NEXT_PUBLIC_ENABLE_MOCK_PAYMENT === "true"` (`:37`) and otherwise returns 501 (`:44-51`). `CONFIRMED`
- **Dev/demo path: the buyer marks their own order paid.** In mock mode the buyer POSTs any `razorpayPaymentId` starting `pay_`/`mock_pay_` (`:41`) and their purchase flips to paid, generating real pending commissions. `app/checkout/page.tsx:155` does exactly this with `pay_${Date.now()}`. This is the intended mock flow, but it means the letter of WORKFLOW.md:27 ("restricted to dev/demo/authorized-admin ONLY") holds only because `NODE_ENV` gates it — there is no *admin* gate, and the flag is `NEXT_PUBLIC_`, i.e. client-visible. `SUSPECTED` risk if anyone ever runs a non-production build for a demo. P1.

**Two further gaps:**
- **A seller can release their own commission.** `update-delivery:47-48` authorises the seller, and marking `delivered` credits wallets and reward units in the same transaction (`:91-109`). No buyer confirmation, no admin step. A seller can mark delivered immediately and be paid. `CONFIRMED` · P1 (business decision, but money moves on one party's say-so)
- **Admins cannot cancel orders at all** — `cancel/route.ts:40-42` has no admin branch, and `order-transitions.ts:35-38` forbids cancelling paid orders outright. So there is **no refund path whatsoever**, contradicting `ARCHITECTURE.md:84`. `CONFIRMED` · P1

### Q13. Which M4/M5 features are actually visible in the UI?

| Feature | Backend | UI | Who sees it | Reachable from nav? |
|---|---|---|---|---|
| **M4** commission calculation | ✅ `commission-engine.ts` | implicit | — | n/a |
| M4 pending→available lifecycle | ✅ `update-delivery:91-105` | ✅ `/store/commissions` | Client | ✅ Sidebar + drawer |
| M4 commission recovery | ✅ `recover-commissions` | ❌ **none** | — | ❌ |
| M4 delivery release | ✅ | ✅ `/store/orders`, `/admin/orders` | Seller, Admin+ | ✅ |
| M4 commission config | ✅ superadmin API | ✅ `/admin/commission` | Superadmin | ✅ |
| **M5** wallet balance | ✅ `wallet-server.ts` | ✅ `/wallet` | all signed-in | ✅ but **no AppShell** |
| M5 ledger / transactions | ✅ `walletTransactions` | ✅ `/wallet` | own only | ✅ (same page) |
| M5 payout request | ✅ `payouts/request` | ✅ `/wallet` | all signed-in | ✅ |
| M5 payout approval | ✅ `payouts/process` | ✅ `/admin/payouts` | **any signed-in user can load the page** | ✅ admin nav |
| M5 rewards progress | ✅ `creditRewardProgress` | ✅ `/store/rewards` | all signed-in | ✅ but **no AppShell** |
| M5 reward config | ✅ superadmin API | ✅ `/admin/settings/rewards` | **unguarded page** | ✅ superadmin nav |
| M5 reward *unlocks* | ✅ written | ❌ unreadable (no rules) | nobody | ❌ |

So **every M4/M5 backend feature has some UI except commission recovery and reward unlocks** — but the four M5 screens are the ones with the shell/guard/token defects (Q5, Q14, §5).

**Policy contradiction on payout approval:** `ARCHITECTURE.md:29` lists "approve payouts" under **Superadmin**; `PROJECT_STATUS.md:42` says "**Superadmin** payout approval flows"; but `ARCHITECTURE.md:97` says "requires **Admin/Superadmin** approval" and the API implements admin+ (`process/route.ts:26-28`). Docs contradict themselves; code follows the looser reading. An Admin can approve and complete withdrawals of real money. `CONFIRMED` · P1 — needs an owner decision.

### Q14. Real data or placeholders?

Field names were checked against `lib/types.ts` and against what the server actually writes.

- **`/` (home)** — **real data, correct field names.** `wallets/{uid}.balancePaise`, `commissions where recipientId==uid && status=="pending"`, `orders where buyerId==uid`, `rewardProgress/{uid}.completedUnitsSold`. All match the server writers and all are permitted by rules. Two caveats: the commissions query needs a composite index (`recipientId`+`status`) and would throw without one (`SUSPECTED` P2); and the catch at `:54-58` logs and leaves every tile at 0, so a failure is indistinguishable from a genuinely empty account (P2).
- **`/admin`** — **broken, shows an error banner.** `:54` unconstrained `orders` list is denied (reproduced on emulator) → `:76-79` sets the error → no stats render at all. And `:62` queries a **non-existent collection `payoutRequests`** filtered on `status === "pending"`, which is not a member of the Payout status union (`types.ts:155`: requested/approved/completed/rejected) — doubly wrong, and swallowed by the inner catch at `:66` so it would silently read 0. `CONFIRMED` · P1
- **`/store`** — real listings from `productListings where sellerId==uid`. OK.
- **`/wallet`** — real data, but `fetchData()` (`:26-50`) has **no try/catch**: any rules denial or missing composite index (both queries use `where(userId)` + `orderBy(createdAt)`) becomes an **unhandled promise rejection** and the page silently shows ₹0.00 with empty lists. There is also no loading state, so a real balance flashes in after an initial ₹0.00. `:84` optimistically decrements the displayed balance even when the server returned `existing: true` (no deduction occurred), showing a wrong balance. `CONFIRMED` · P2
- **`/store/rewards`** — real data; same missing try/catch (`:22-38`). OK otherwise.
- **`/admin/settings/rewards`** — **fabricates config on failure.** `:29` falls back to `[{id:"t1", requiredUnitsSold:10, name:"Starter Badge"}]` whenever the API call fails or returns no tiers. A superadmin whose GET failed transiently sees a plausible-looking tier and can overwrite real config by pressing Save. `CONFIRMED` · P1
- **`StatCard`** (`components/ui/StatCard.tsx`) — clean. No hard-coded trends or sample values; `subtext` is optional and unused by the dashboards. No finding.
- **`AppShell.tsx:58-59`** — the mobile header hard-codes the title **"Home"** on every page and the avatar initials **"PN"** for every user. `CONFIRMED` · P2

### Q15. Stale / duplicate routes, components, types, docs

**Duplicate checkout paths**
- **Live:** `app/checkout/page.tsx` — reached from `/cart` (`cart/page.tsx:207`), uses the authoritative `/api/checkout/init` → `/api/checkout/verify` flow, clears the cart at `:173`.
- **Legacy, dead:** `app/checkout/[productId]/page.tsx` — **zero inbound links** (grepped all of `app/` and `components/`). It is an M2-era single-item flow that does a client-side `addDoc(collection(db,"orders"))` (`:111`), which `firestore.rules:164` denies outright. Even if reached by URL it throws. Delete candidate. `CONFIRMED` · P3

**Components with zero importers:** none. Every component in `components/` and `components/ui/` has at least one importer. Two are effectively single-purpose: `Textarea` is used **only** by `/styleguide:98`, and `ProductCard` only by `/products:114`. If `/styleguide` is removed, `Textarea` becomes dead. `CONFIRMED`

**Unused dependencies:** `framer-motion` ^13.1.1 and `razorpay` ^2.9.8 — **zero imports anywhere** in `app/`, `components/`, `lib/`. `framer-motion` is still listed in the tech stack at `ARCHITECTURE.md:135`. `CONFIRMED` · P3

**Types**
- `WalletTransaction.type` includes `"purchase"` — never written by anything. Writers use `commission` (`wallet-server.ts:36`), `withdrawal` (`payouts/request:69`), `reversal` (`payouts/process:80`). `CONFIRMED` · P3
- `CommissionRecord.status` includes `"reversed"` and `reversedAt` — **never written**; no reversal code exists. `/store/commissions:85` renders a "Reversed" badge that can never appear. `CONFIRMED` · P3
- `Product.price` is a **rupee float** (`types.ts:31`), converted at `checkout/init:91` via `Math.round(price*100)`, while the entire rest of the system is integer paise. Inconsistent money representation at the catalogue boundary. `CONFIRMED` · P2
- `Order.status` union has no `"delivered"` member (`types.ts:125`), yet `recover-commissions:44` and `:69` test `orderData.status === 'delivered'` — dead branches. `CONFIRMED` · P3
- `UserProfile` lacks `updatedAt`, which `admin/users/[uid]:88` writes. Shape drift. `CONFIRMED` · P3
- Order documents receive a `commissionSnapshot` field (`checkout/verify:167`) that appears in **no** type. `CONFIRMED` · P3
- `types.ts:132` still says "Structural foundations for future milestones (M4/M5)" — both shipped. P3.

**Docs**
- `docs/PROJECT_STATUS.md` — **the entire "Baseline Assessment" is duplicated** (lines 1-26 and 28-53) with **contradictory** content: the first copy lists Commission Engine, Wallet & Payouts, Rewards, Payments, Marketplace under "🔴 NOT IMPLEMENTED"; the second lists the same items under "✅ COMPLETE". Both copies retain a stale "🟡 Orders: forces the buyer to be the seller" and "Security Rules … actively blocks the new C2C marketplace model", neither of which is true of the current code. `CONFIRMED` · P3
- `docs/IMPLEMENTATION_PLAN.md` — **status is two milestones behind.** Header `:3` "M4 — Commission Engine (Next)"; table `:27-28` "M4 = Next, M5 = Pending"; closing `:43-44` "ready to begin M4". Reality: M5 is done. `CONFIRMED` · P3
- `docs/ARCHITECTURE.md:84` — claims cancellation/refund "automatically reverses every commission and wallet transaction". **No reversal code exists.** The only reversal is a rejected *payout* refund (`payouts/process:67-85`). `CONFIRMED` · P2 (misleading on a money path)
- `ARCHITECTURE.md:29` vs `:97` — contradict each other on who approves payouts (Q13).
- `README.md` — untouched `create-next-app` boilerplate; says nothing about this project. `CONFIRMED` · P3
- **Versioning:** `package.json` 0.3.0 matches `WORKFLOW.md:38`'s banked checkpoint `v0.3.0` for M5 completion. Consistent — though `WORKFLOW.md:14` oddly calls the commission engine "the M5 commission engine" when it is M4. P3.

**Repo junk**

| Item | Tracked? | Gitignored? | Referenced? | Note |
|---|---|---|---|---|
| `firestore-debug.log` (151 KB) | no | **yes** (`.gitignore:44`) | no | Fine; emulator regenerates it |
| `tsconfig.tsbuildinfo` (193 KB) | no | **yes** (`:40`) | no | Fine |
| `.env.local` | no | **yes** (`:34`) | — | Fine |
| **`fix_env.js`** | no | **NO** | **nothing** | Would be committed by `git add .`. It *blanks* `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` in `.env.local` — running it silently breaks the Admin SDK. Destructive, undocumented, unreferenced. `CONFIRMED` · P2 |
| **`design-reference/`** (4 × `.dc.html`) | no | **NO** | nothing | Would be committed by `git add .`. P3 |
| Nested `.tar.gz` archives | — | — | — | **None found.** The prompt anticipated these; they are not present. |

`/styleguide` is reachable in the production nav for all roles (`Sidebar.tsx:307`) and is a live route in the build. `CONFIRMED` · P2

**Tests referencing removed code:** none — all 78 pass. **Coverage gaps** (all money- or auth-adjacent, all currently untested):
- invite role validation / the Q9 escalation — **no test**
- `PATCH /api/admin/users/[uid]` (roles allowlist, sponsor validation) — **no test**
- sponsor cycles / self-sponsorship *via the API* — **no test** (only the rules path is tested)
- `checkout/init` (pricing, grouping, stock) — **no test**
- `orders/cancel` API — only the pure transition helper is tested (`m31.transitions.test.ts`)
- float→paise conversion at `checkout/init:91` — **no test**

### Q16. What should NOT be changed during M5.1

See §7 for the full list with protecting tests.

---

## 3. Role × Navigation matrix

`isAdmin()` = has `admin` **or** `superadmin`. Client = `roles:["client"]`; A+C = `roles:["admin","client"]`.

### Desktop Sidebar (`components/layout/Sidebar.tsx`)

| Item | Href | Client | Admin | Superadmin | Admin+Client | Source |
|---|---|:-:|:-:|:-:|:-:|---|
| Home | `/` | ✅ | ✅ | ✅ | ✅ | `:11` |
| Products | `/products` | ✅ | ✅ | ✅ | ✅ | `:22` |
| Cart | `/cart` | ✅ | ✅ | ✅ | ✅ | `:33` |
| My Orders | `/orders` | ✅ | ✅ | ✅ | ✅ | `:45` |
| *Seller Tools* header | — | ✅ | ✅ ⚠️ | ✅ ⚠️ | ✅ | `:267` unconditional |
| My Store | `/store` | ✅ | ✅ ⚠️ ejects | ✅ ⚠️ ejects | ✅ | `:60` |
| Sales | `/store/orders` | ✅ | ✅ ⚠️ ejects | ✅ ⚠️ ejects | ✅ | `:71` |
| Commissions | `/store/commissions` | ✅ | ✅ ⚠️ ejects | ✅ ⚠️ ejects | ✅ | `:83` |
| Rewards | `/store/rewards` | ✅ | ✅ | ✅ | ✅ | `:94` (no guard on page) |
| Wallet | `/wallet` | ✅ | ✅ | ✅ | ✅ | `:104` (no guard on page) |
| *Admin* header | — | ❌ | ✅ | ✅ | ✅ | `:276` |
| Dashboard | `/admin` | ❌ | ✅ | ✅ | ✅ | `:117` |
| Products (admin) | `/admin/products` | ❌ | ✅ | ✅ | ✅ | `:130` |
| Orders (admin) | `/admin/orders` | ❌ | ✅ | ✅ | ✅ | `:141` |
| Payouts | `/admin/payouts` | ❌ | ✅ | ✅ | ✅ | `:156` |
| Clients/Users | `/admin/users` | ❌ | ✅ | ✅ | ✅ | `:167` |
| Invites | `/admin/invites` | ❌ | ✅ | ✅ | ✅ | `:180` |
| *Superadmin* header | — | ❌ | ❌ | ✅ | ❌ | `:292` |
| Commission Config | `/admin/commission` | ❌ | ❌ | ✅ | ❌ | `:193` |
| Reward Config | `/admin/settings/rewards` | ❌ | ❌ | ✅ | ❌ | `:204` |
| **Styleguide** | `/styleguide` | ✅ ⚠️ | ✅ ⚠️ | ✅ ⚠️ | ✅ ⚠️ | `:307` ungated |
| **Settings** | `/settings` | ✅ 💥 | ✅ 💥 | ✅ 💥 | ✅ 💥 | `:322` **404** |

### Mobile (`components/layout/MobileNav.tsx`)

| Item | Href | Client | Admin | Superadmin | A+C | Source |
|---|---|:-:|:-:|:-:|:-:|---|
| Home (bar) | `/` | ✅ | ✅ | ✅ | ✅ | `:25` |
| Products (bar) | `/products` | ✅ | ✅ | ✅ | ✅ | `:34` |
| Admin (bar) | `/admin` | ❌ | ✅ | ✅ | ✅ | `:46` |
| More (drawer toggle) | — | ✅ | ✅ | ✅ | ✅ | `:59` |
| My Store … Wallet (drawer) | `/store*`, `/wallet` | ✅ | ✅ | ✅ | ✅ | `:87-115` |
| Admin group (drawer) | `/admin/*` | ❌ | ✅ | ✅ | ✅ | `:129-157` |
| Superadmin group (drawer) | `/admin/commission`, `/admin/settings/rewards` | ❌ | ❌ | ✅ | ❌ | `:173-180` |
| **Settings** | `/settings` | ✅ 💥 | ✅ 💥 | ✅ 💥 | ✅ 💥 | `:192` **404** |
| **Cart** | `/cart` | ❌ | ❌ | ❌ | ❌ | **absent entirely** |
| **My Orders** | `/orders` | ❌ | ❌ | ❌ | ❌ | **absent entirely** |
| Styleguide | `/styleguide` | ❌ | ❌ | ❌ | ❌ | absent (desktop-only) |

**Desktop/mobile mismatches:** `/cart` and `/orders` missing on mobile (**P1** — breaks buying on a phone); `/styleguide` desktop-only (inconsistent, but the better behaviour).

---

## 4. Role × Capability matrix

| Capability | Client | Admin | Superadmin | Enforced in | UI |
|---|:-:|:-:|:-:|---|---|
| Create client invite | ❌ | ✅ | ✅ | `api/admin/invites:71` | `/admin/invites` |
| Create admin invite | ❌ | ❌ | ✅ | `:76-78` | `/admin/invites:109` |
| **Create superadmin invite** | ❌ | **✅ 🔴** | **✅ 🔴** | **unchecked `:74-94`** | API only |
| Delete invite | ❌ | ✅ client only | ✅ any | `invites/[token]:38-40` | `/admin/invites` |
| View users | ❌ | ✅ clients only | ✅ all | `api/admin/users:37-42` | `/admin/users` |
| Suspend / activate user | ❌ | ✅ clients | ✅ all | `users/[uid]:51-53` | `/admin/users:155` |
| Change roles | ❌ | ❌ | ✅ (**no allowlist 🔴**) | `:56-77` | `prompt()` `:163` |
| Assign superadmin | ❌ | ❌ | ❌ | `:63-65` | — |
| Remove superadmin | ❌ | ❌ | ❌ (force-restored) | `:68-71` | — |
| Delete user | ❌ | ❌ | ❌ | `rules:106`, no API | — |
| **Change sponsor** | ❌ | ❌ | ✅ (**no validation 🔴**) | `:80-85` | `prompt()` `:171` |
| Create product | ❌ | ✅ | ✅ | `rules:20` | `/admin/products` |
| Create listing | ✅ | ❌ | ❌ | `rules:51` | `/store` |
| Buy | ✅ | ✅ | ✅ | `checkout/init` | `/cart` → `/checkout` |
| Mark order paid | ❌ | ❌ | ❌ | `rules:165`; API mock-only | mock only |
| Mark shipped/delivered | ✅ own sales | ✅ | ✅ | `update-delivery:46-61` | `/store/orders`, `/admin/orders` |
| Cancel order (pending) | ✅ own | ❌ | ❌ | `cancel:40-42` | `/orders:121` |
| Refund | ❌ | ❌ | ❌ | **not implemented** | — |
| Recover commissions | ✅ own sales | ❌ | ✅ | `recover-commissions:37-42` | **none** |
| View own commissions | ✅ | ✅* | ✅* | `rules:171` | `/store/commissions` (client-gated) |
| Request payout | ✅ | ✅ | ✅ | `payouts/request` | `/wallet` |
| Approve/complete payout | ❌ | **✅** | ✅ | `payouts/process:26-28` | `/admin/payouts` |
| Edit commission config | ❌ | ❌ | ✅ | `commission-config:21` | `/admin/commission` |
| Edit reward config | ❌ | ❌ | ✅ | `rewards-config:54` | `/admin/settings/rewards` |
| Read commission config | ✅ | ✅ | ✅ | `rules:195` | — |

\* Admins hold commissions only if they are also in a sponsor chain; the `/store/commissions` page gates on `roles.includes('client')`.

---

## 5. Issues table

| ID | Sev | Category | Location | What's wrong | Evidence | Suggested fix (one line) |
|---|---|---|---|---|---|---|
| **I-01** | **P0** | security | `app/api/admin/invites/route.ts:74-94` | Any Admin can create a `role:"superadmin"` invite; the guard only blocks `"admin"` | Emulator probe: invite role → `roles:["superadmin"]` created; `firestore.rules:81` copies verbatim; `invite/[token]/page.tsx:131` | Allowlist `requestedRole` to `client\|admin` server-side and constrain the role value in `rules:81`. |
| **I-02** | **P0** | security | `app/api/admin/users/[uid]/route.ts:80-85` | `sponsorId` written with no existence / client-role / self / cycle check; Admin SDK bypasses `rules:95-104` | Rules validate, API does not; UI is a raw UID prompt | Re-implement the rules' sponsor invariants in the API, plus a cycle walk. |
| **I-03** | **P0** | data-integrity | `lib/commission-server.ts:17-30`, `:68-73` | Sponsor cycle yields a repeated recipient → duplicate `comm_` doc id → last-write-wins → pool silently under-distributed | No visited-set in `resolveSponsorChain`; `t.set` on the same ref | Deduplicate the chain by uid before distributing. |
| **I-04** | **P0** | security | `app/api/admin/users/[uid]/route.ts:56-77` | `roles` stored with no allowlist; UI supplies free text via `prompt()` | `page.tsx:163`; arbitrary strings accepted (probe) | Validate every element against `superadmin\|admin\|client`. |
| **I-05** | **P1** | broken-feature | `app/admin/page.tsx:54` | Unconstrained `orders` list is denied for admins → catch at `:76` blanks the whole dashboard | Emulator: "admin CANNOT list all orders" | Fetch admin stats through `/api/admin/orders` instead of the client SDK. |
| **I-06** | **P1** | bug | `app/admin/page.tsx:62-65` | Reads non-existent collection `payoutRequests` and filters `status==="pending"`, not a valid Payout status | Real collection is `payouts`; statuses are requested/approved/completed/rejected (`types.ts:155`) | Read `payouts` via the admin API and count `status === "requested"`. |
| **I-07** | **P1** | security | `app/admin/payouts/page.tsx`, `app/admin/settings/rewards/page.tsx` | No role guard at all — any signed-in Client renders the admin UI | Neither file contains `isAdmin`/`roles`; cf. every other admin page | Add the same `useEffect` redirect guard the other admin pages use. |
| **I-08** | **P1** | broken-UI | `/wallet`, `/store/rewards`, `/admin/payouts`, `/admin/settings/rewards` | No `AppShell` — no sidebar, no nav, no way back | `grep -c AppShell` = 0 in all four | Wrap each page in `AppShell`. |
| **I-09** | **P1** | broken-feature | `components/layout/MobileNav.tsx` | `/cart` and `/orders` absent from bottom bar *and* drawer — buying is desktop-only | grep: no `href="/cart"`, no `href="/orders"` | Add Cart and My Orders to the mobile drawer. |
| **I-10** | **P1** | security | `app/api/payouts/request/route.ts:29` | Doc id `req_${idempotencyKey}` is client-chosen and not namespaced by uid — cross-user collision returns silent success | Key comes from `wallet/page.tsx:72` | Namespace the id as `req_${uid}_${key}`. |
| **I-11** | **P1** | broken-feature | `app/api/payouts/request/route.ts` | No `status` check — a suspended user can still withdraw | Only `checkout/init:49` checks status | Reject non-`active` users in every mutating API. |
| **I-12** | **P1** | broken-feature | `app/admin/settings/rewards/page.tsx:29` | On API failure, seeds a fake "Starter Badge" tier; Save then overwrites real config | `else setTiers([{id:"t1",…}])` | Render an error state instead of fabricated defaults. |
| **I-13** | **P1** | broken-feature | `app/api/orders/cancel/route.ts:40-42`, `lib/order-transitions.ts:35-38` | No admin cancel path and paid orders can never be cancelled → no refund exists, contradicting `ARCHITECTURE.md:84` | No admin branch; explicit refusal | Decide refund scope for M5.1; until then fix the doc. |
| **I-14** | **P1** | security | `app/api/admin/payouts/process/route.ts:26-28` | Plain Admin can approve/complete withdrawals; docs say Superadmin | vs `ARCHITECTURE.md:29`, `PROJECT_STATUS.md:42` | Confirm intent with the owner, then tighten to superadmin or fix the docs. |
| **I-15** | **P1** | broken-feature | `app/api/orders/update-delivery/route.ts:47-48` | A seller can mark their own order delivered, releasing their own commission and reward units | Delivery triggers credits at `:91-109` | Require buyer confirmation or admin approval for the delivered transition. |
| **I-16** | **P1** | bug | `app/api/checkout/verify/route.ts:123-137` | If `settings/commission` is missing, the order is marked paid with **zero** commissions and no error | `if (configDoc.exists)` with no else | Fail the transaction when commission config is absent. |
| **I-17** | **P2** | broken-UI | `Sidebar.tsx:322`, `MobileNav.tsx:192` | `/settings` linked for every role; route does not exist | Absent from build manifest | Remove the link or create the route. |
| **I-18** | **P2** | broken-UI | `TopBar.tsx:150,157` | "Profile" and "Bank details" are dead `#` anchors; no bank details are collected anywhere | No `/settings`, no bank UI; `bankRef` unused | Build a bank-details screen before any real payout run. |
| **I-19** | **P2** | broken-UI | `wallet`, `store/rewards`, `admin/payouts`, `admin/settings/rewards` | Use undefined classes (`text-muted-foreground`, `bg-secondary`, `text-foreground`, `bg-surface-50`) and raw palette (`text-green-600`) that bypass the tokens in `styles/globals.css` | 21 occurrences, all in the four M5 pages | Port the four M5 pages onto the design tokens. |
| **I-20** | **P2** | bug | `app/wallet/page.tsx:26-50`, `app/store/rewards/page.tsx:22-38` | `fetchData()` has no try/catch → unhandled rejection; page shows ₹0.00 as if real | Both are `async` with no guard | Add try/catch plus explicit loading and error states. |
| **I-21** | **P2** | broken-UI | `components/layout/AppShell.tsx:58-59` | Mobile header hard-codes the title "Home" and avatar initials "PN" for every page and user | Literal strings | Derive both from the route and profile. |
| **I-22** | **P2** | security | `fix_env.js` | Untracked **and un-gitignored**; blanks `FIREBASE_CLIENT_EMAIL`/`FIREBASE_PRIVATE_KEY` in `.env.local`; referenced by nothing | `git check-ignore` → NOT-IGNORED | Delete it, or gitignore and document it. |
| **I-23** | **P2** | stale | `docs/ARCHITECTURE.md:84` | Claims automatic commission/wallet reversal on cancellation; no such code exists | Only payout-rejection refund exists | Correct the doc or schedule the feature. |
| **I-24** | **P2** | bug | `lib/types.ts:31`, `app/api/checkout/init/route.ts:91` | `Product.price` is a rupee float converted with `Math.round(price*100)`, inconsistent with integer paise everywhere else | Money representation split across the catalogue boundary | Store catalogue prices in paise. |
| **I-25** | **P2** | over-engineering | `app/api/orders/recover-commissions/route.ts` | Fully built, 96 lines, **zero callers** | Grep of all `.tsx` | Expose it to superadmins or remove it. |
| **I-26** | **P2** | bug | `lib/wallet-server.ts:106`, `firestore.rules` | `rewardUnlocks` is written but has no rules block → falls to catch-all deny → unreadable by anyone, and no UI reads it | No `match /rewardUnlocks/` | Add a read-own rule and surface unlocks, or drop the writes. |
| **I-27** | **P2** | broken-UI | `app/admin/users/page.tsx:163,171,66,87` | Role and sponsor editing use `prompt()`; errors use `alert()` | Raw browser dialogs | Replace with the existing `Modal` + `Toast` components. |
| **I-28** | **P2** | stale | `app/styleguide/page.tsx` + `Sidebar.tsx:307` | Dev styleguide shipped in production nav for every role | Live route in build output | Gate behind a dev flag or remove from nav. |
| **I-29** | **P2** | bug | `app/wallet/page.tsx:84` | Balance is optimistically decremented even when the API returns `existing: true` (no deduction) | Ignores `data.existing` | Re-fetch the wallet instead of guessing. |
| **I-30** | **P2** | bug | `app/page.tsx:35`, `wallet:34-47` | Composite-index-requiring queries with no error surface; a missing index reads as an empty account | `where`+`where` / `where`+`orderBy` | Add the indexes and surface query errors. `SUSPECTED` |
| **I-31** | **P3** | stale | `app/checkout/[productId]/page.tsx` | Dead legacy route, zero links; its client-side `addDoc` to `orders` is denied by `rules:164` anyway | grep + rules | Delete. |
| **I-32** | **P3** | stale | `docs/PROJECT_STATUS.md:1-53` | Baseline Assessment duplicated with directly contradictory status lines | Both copies present | Delete the stale first copy. |
| **I-33** | **P3** | stale | `docs/IMPLEMENTATION_PLAN.md:3,27-28,43` | Says M4 is "Next" and M5 "Pending"; both shipped | vs `ARCHITECTURE.md:12` | Update to M5 complete / M6 next. |
| **I-34** | **P3** | over-engineering | `package.json:15,17` | `framer-motion` and `razorpay` are declared but never imported | Grep across all source | Remove, or keep razorpay with a note that M7 needs it. |
| **I-35** | **P3** | stale | `lib/types.ts:145,185,188,125` | `"purchase"` txn type, `"reversed"` status + `reversedAt`, `Order.status:"delivered"` — never written; `/store/commissions:85` renders an unreachable badge | No writers | Remove or implement. |
| **I-36** | **P3** | bug | `app/api/orders/cancel/route.ts:51-64` | Stock-restore branch for paid orders is unreachable — `validateCancellation` rejects paid orders first | `order-transitions.ts:35-38` | Remove the dead branch or allow admin refunds. |
| **I-37** | **P3** | stale | `design-reference/` | Untracked and un-gitignored; would be swept in by `git add .` | `git check-ignore` → NOT-IGNORED | Gitignore or move out of the repo. |
| **I-38** | **P3** | bug | `app/api/admin/invites/route.ts:34` | `where("role","in",["client",null])` — Firestore rejects `null` inside `in`; the `:41` in-memory filter already does the work | Redundant + likely throws | Drop the `where` and keep the in-memory filter. `SUSPECTED` |
| **I-39** | **P3** | bug | `app/api/admin/commission-config/route.ts:49` | `sum !== 100` on floats — e.g. `33.33+33.33+33.34` can fail exact equality and reject a valid config | Float accumulation | Compare with an epsilon or require integers. `SUSPECTED` |
| **I-40** | **P3** | cleanup | repo-wide | 134 lint errors (120 × `no-explicit-any`), 33 unused vars, 7 hook-dependency warnings | `npm run lint` | Type the `any`s in `lib/` first — they sit on the money paths. |
| **I-41** | **P3** | bug | `app/api/checkout/init/route.ts:118-153` | Abandoned checkouts leave orphan `pending` purchases and orders forever; nothing reaps them | No cleanup path | Add a TTL or reap pending purchases. |
| **I-42** | **P3** | bug | `app/api/admin/orders/route.ts:54-58` | Reads every order with no pagination | Unbounded query | Paginate. |
| **I-43** | **P3** | stale | `README.md` | Untouched `create-next-app` boilerplate | Whole file | Replace with real setup instructions. |

---

## 6. Tooling results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **PASS** — exit 0, no output. |
| `npm run lint` | **FAIL** — 175 problems: **134 errors, 41 warnings**. By rule: `@typescript-eslint/no-explicit-any` ×120, `no-unused-vars` ×33, `react-hooks/exhaustive-deps` ×7, `no-require-imports` ×1 (`fix_env.js:2`). Concentrated in `lib/commission-server.ts`, `lib/wallet-server.ts`, the API routes, and `tests/`. |
| `npm run build` | **PASS** — compiled and generated all routes. Confirms **no `/settings` route exists** and that no `proxy.ts`/`middleware.ts` is registered. All pages are Static or client-rendered; only `/api/**` and dynamic segments are server-rendered on demand. |
| `npm run test:rules` | **PASS** — emulator started cleanly; **10 test files, 78/78 tests passed** in 10.7s. Files run: `firestore.rules.test.ts`, `m31.transitions.test.ts`, `m4.commission.test.ts`, `m4.commission.lifecycle.test.ts`, `m4.integration.test.ts`, `m4.e2e.test.ts`, `m4.orders.api.test.ts`, `m5.wallet.test.ts`, `m5.payouts.test.ts`, `m5.rewards.test.ts`. |

Two additional read-only probes were run against the emulator to verify findings I-01 and I-05 (scripts kept outside the repo; no project file created or modified). Both reproduced the defects exactly as described. `git status --porcelain` is byte-identical to the session start.

---

## 7. Do-not-change list for M5.1

Ranked by blast radius. Each item names what protects it.

| # | Do not change | Why | Protecting tests |
|---|---|---|---|
| 1 | **Auth: email/password + phone OTP, `AuthProvider`, `login/`, `forgot-password/`, `invite/[token]` signup mechanics** | Explicit **"Authentication Freeze"** — `IMPLEMENTATION_PLAN.md:36` declares it complete and known-good | None automated — human-verified only (`WORKFLOW.md:21`). Change nothing here without an owner gate. |
| 2 | **Integer-paise math in `lib/commission-engine.ts`** — floor-then-remainder-to-seller | The pool must be exhausted exactly; the A–F payout examples gate this (`WORKFLOW.md:14`) | `m4.commission.test.ts` (1/2/5-person chains, rounding), `m4.integration.test.ts:85` "exact paise conservation" |
| 3 | **Deterministic idempotency keys** — `comm_{orderId}_{recipientId}`, `wallet_txn_comm_{id}`, `reward_txn_order_{orderId}_{userId}`, `wallet_txn_payout_{id}`, `unlock_{userId}_{tierId}` | These key formats *are* the exactly-once guarantee; changing a format re-credits every historical record | `m4.commission.test.ts:147`, `m5.wallet.test.ts:40`, `m5.rewards.test.ts:123`, `m5.payouts.test.ts:94` |
| 4 | **Read-before-write transaction discipline** in `update-delivery`, `checkout/verify`, `wallet-server` (helpers return deferred write closures) | Firestore requires all reads before writes; the closure pattern is load-bearing, not stylistic | `m4.e2e.test.ts:153`, `m4.orders.api.test.ts:150` |
| 5 | **`firestore.rules` financial lockdown** — `commissions`, `wallets`, `walletTransactions`, `payouts`, `rewardProgress`, `rewardTransactions` read-own / write-never; `orders`/`purchases` create+update `false`; `settings` write `false`; catch-all deny `:199` | The entire "clients cannot touch money" principle (`IMPLEMENTATION_PLAN.md:37`) | `firestore.rules.test.ts:208` (F1), `m4.integration.test.ts:60,72`, `m4.commission.lifecycle.test.ts:77` |
| 6 | **Sponsor rules `:95-104`** (superadmin-only, `hasOnly(['sponsorId'])`, no self-sponsor, client-only sponsor) | Correct as written. **Fix the API to match it — do not relax the rule to match the API.** | `firestore.rules.test.ts:52-91` (tests 1-5) |
| 7 | **Deterministic listing IDs `{productId}_{sellerId}`** and the listing create/update rules | M1.1 hardening; `checkout/init:71` and `verify:89` both reconstruct this id | `firestore.rules.test.ts:116-146` (L1-L6) |
| 8 | **Order lifecycle transition table** in `lib/order-transitions.ts` | pending→shipped→delivered one-way, no rollback; delivery is what releases money | `m31.transitions.test.ts` (13 tests), `m4.orders.api.test.ts:138,143` |
| 9 | **Payout state machine** requested→approved→completed, reject-refunds-once | Double-refund protection | `m5.payouts.test.ts:148,159,172` |
| 10 | **Mock-payment boundary** `checkout/verify:29-51` — fail-closed 501 in production | The only thing keeping unverified payments out of production (`ARCHITECTURE.md:92` defers real Razorpay to M7) | No direct test — treat as a human gate (`WORKFLOW.md:27`) |
| 11 | **Public API request/response shapes** — `{items,addressId}`, `{purchaseId,razorpayOrderId,razorpayPaymentId,razorpaySignature}`, `{orderId,deliveryStatus}`, `{amountPaise,idempotencyKey}`, `{payoutId,status,bankRef}` | Mocked API tests assert these; UI callers depend on them | `m4.orders.api.test.ts`, `m5.payouts.test.ts`, `m5.rewards.test.ts` |
| 12 | **Firestore document shapes** for `commissions`, `walletTransactions`, `payouts`, `rewardProgress` | Already-written production-shaped data; field renames orphan history | `m5.wallet.test.ts`, `m5.rewards.test.ts` |
| 13 | **Banked checkpoint `v0.3.0`** (`WORKFLOW.md:38`) and the `AGENTS.md` nextjs-agent-rules block | v0.2.3 and v0.3.0 are known-good; the AGENTS.md block is regenerated by `next dev` and should be committed, not stripped | — |

**Corollary:** I-01 through I-04 are fixes *inside* API routes and the invite-role rule — none of them requires touching items 2-5, 8 or 9. They can be done without disturbing anything banked.

---

## 8. Open questions for the owner

1. **Should a plain Admin be able to approve and complete payouts?** The docs contradict themselves (`ARCHITECTURE.md:29` vs `:97`); the code says yes. Real money.
2. **Should an Admin who sends a client invite become that client's sponsor** and therefore earn commission from their sales? That is current behaviour (`admin/invites:89`) and it is silent.
3. **Should a seller be able to mark their own sale delivered** and thereby release their own commission, with no buyer or admin confirmation? (I-15)
4. **Is commission reversal on cancel/refund in scope?** `ARCHITECTURE.md:84` promises it; nothing implements it; paid orders cannot currently be cancelled at all.
5. **What is `/settings` meant to contain?** It is linked from both navs for every role and does not exist. Profile + bank details would be the obvious tenants, and bank details are a hard prerequisite for any real payout.
6. **Should `/styleguide` ship to production?** Currently in the sidebar for all roles.
7. **Can `NEXT_PUBLIC_ENABLE_MOCK_PAYMENT` ever be true in a deployed environment?** I verified the `NODE_ENV === "production"` guard in code but could not observe your deployment configuration. `UNVERIFIED` — confirm via hosting env vars.
8. **Do the required Firestore composite indexes exist in the real project?** `recipientId`+`status` on `commissions`, `userId`+`createdAt` on `walletTransactions` and `payouts`, `active`+`createdAt` on `products`. There is no `firestore.indexes.json` in the repo and `firebase.json` declares only rules, so I could not verify against the live project — the emulator does not enforce indexes. `UNVERIFIED` — if missing, several dashboards read as empty rather than erroring. (I-30)
9. **Is there existing production data** whose `users` documents already carry the drifted `updatedAt` field, or invites with unexpected `role` values? Worth auditing the live `users` collection for `roles` values outside `{superadmin,admin,client}` given I-01/I-04.
10. **Intended suspension semantics?** Today `status:"suspended"` blocks only checkout and listing writes. Should it block login outright?

---

## Appendix A — Route inventory

| Route | File | Intended for | Guard | Reads / writes |
|---|---|---|---|---|
| `/` | `app/page.tsx` | all | AppShell (auth only); **no role logic** | R: `wallets/{uid}`, `commissions`, `orders`, `rewardProgress/{uid}` |
| `/login` | `app/login/page.tsx` | logged-out | redirects in if authed | Firebase Auth |
| `/forgot-password` | `app/forgot-password/page.tsx` | logged-out | none | Firebase Auth |
| `/invite/[token]` | `app/invite/[token]/page.tsx` | invitee | token validity | R: `invites/{token}`; W: `users/{uid}`, `invites/{token}` |
| `/products` | `app/products/page.tsx` | all | AppShell | R: `products where active==true` |
| `/products/[id]` | `app/products/[id]/page.tsx` | all | AppShell + `:38` | R: `products/{id}`, `productListings` |
| `/cart` | `app/cart/page.tsx` | buyers | AppShell | R/W: `carts/{uid}` |
| `/checkout` | `app/checkout/page.tsx` | buyers | AppShell; `:42` → `/cart` if empty | `/api/checkout/init`, `/api/checkout/verify` |
| `/checkout/[productId]` | `app/checkout/[productId]/page.tsx` | **DEAD** | AppShell | W: `addDoc(orders)` — **denied by rules** |
| `/orders` | `app/orders/page.tsx` | buyers | AppShell + `:79` | R: `orders where buyerId==uid`; `/api/orders/cancel` |
| `/orders/[orderId]` | `app/orders/[orderId]/page.tsx` | buyer | AppShell + `:56` | R: `orders/{id}` |
| `/store` | `app/store/page.tsx` | Client | AppShell + client `:45` | R/W: `productListings`; R: `products` |
| `/store/orders` | `app/store/orders/page.tsx` | Client seller | AppShell + client `:23` | R: `orders where sellerId==uid`; `/api/orders/update-delivery` |
| `/store/commissions` | `app/store/commissions/page.tsx` | Client | AppShell + client `:20` | R: `commissions where recipientId==uid` |
| `/store/rewards` | `app/store/rewards/page.tsx` | Client | **none** (auth only); **no AppShell** | R: `settings/rewards`, `rewardProgress/{uid}` |
| `/wallet` | `app/wallet/page.tsx` | all | **none** (auth only); **no AppShell** | R: `wallets`, `walletTransactions`, `payouts`; `/api/payouts/request` |
| `/admin` | `app/admin/page.tsx` | Admin+ | client-side redirect `:24` | R: `products`, `orders` ❌, `payoutRequests` ❌ |
| `/admin/products` | `app/admin/products/page.tsx` | Admin+ | client-side `:48` | R/W: `products` |
| `/admin/orders` | `app/admin/orders/page.tsx` | Admin+ | client-side `:21` | `/api/admin/orders`, `/api/orders/update-delivery` |
| `/admin/users` | `app/admin/users/page.tsx` | Admin+ | client-side `:22` | `/api/admin/users`, `/api/admin/users/[uid]` |
| `/admin/invites` | `app/admin/invites/page.tsx` | Admin+ | client-side `:22` | `/api/admin/invites` |
| `/admin/payouts` | `app/admin/payouts/page.tsx` | Admin+ | **NONE**; **no AppShell** | `/api/admin/payouts`, `/api/admin/payouts/process` |
| `/admin/commission` | `app/admin/commission/page.tsx` | Superadmin | client-side `:31` | R: `settings/commission`; `/api/admin/commission-config` |
| `/admin/settings/rewards` | `app/admin/settings/rewards/page.tsx` | Superadmin | **NONE**; **no AppShell** | `/api/admin/rewards-config` |
| `/styleguide` | `app/styleguide/page.tsx` | dev | none; no AppShell | none |
| `/settings` | — | — | — | **DOES NOT EXIST** (linked from both navs) |

## Appendix B — API inventory

| Route | Methods | Auth check (where) | Collections | Called by |
|---|---|---|---|---|
| `/api/checkout/init` | POST | token `:14`; `status=="active"` `:49` | R `users`,`addresses`,`products`,`productListings`; W `purchases`,`orders` | `/checkout` |
| `/api/checkout/verify` | POST | token `:15`; `buyerId==uid` `:63` | R/W `purchases`,`orders`,`productListings`,`commissions`,`settings` | `/checkout` |
| `/api/orders/cancel` | POST | token `:16`; buyer or seller `:40` | R/W `orders`,`productListings` | `/orders` |
| `/api/orders/update-delivery` | POST | token `:16`; seller or admin+ `:46-57` | R/W `orders`,`commissions`,`wallets`,`walletTransactions`,`rewardProgress`,`rewardTransactions`,`rewardUnlocks`,`settings` | `/store/orders`, `/admin/orders` |
| `/api/orders/recover-commissions` | POST | token `:15`; seller or superadmin `:37-42` | R/W `orders`,`commissions`,`wallets`,`walletTransactions` | **NOBODY** |
| `/api/payouts/request` | POST | token `:14`; own wallet `:38` | R/W `wallets`,`payouts`,`walletTransactions` | `/wallet` |
| `/api/admin/payouts` | GET | token `:14`; admin+ `:27` | R `payouts` | `/admin/payouts` |
| `/api/admin/payouts/process` | POST | token `:16`; admin+ `:26` | R/W `payouts`,`wallets`,`walletTransactions` | `/admin/payouts` |
| `/api/admin/orders` | GET | token `:14`; admin+ `:26` | R `orders` | `/admin/orders` |
| `/api/admin/users` | GET | token `:14`; admin+ `:28` | R `users` | `/admin/users` |
| `/api/admin/users/[uid]` | PATCH | token `:15`; admin+ `:28`; roles/sponsor superadmin `:57`,`:81` | R/W `users` | `/admin/users` |
| `/api/admin/invites` | GET, POST | token `:15`/`:58`; admin+ `:27`/`:71` | R/W `invites` | `/admin/invites` |
| `/api/admin/invites/[token]` | DELETE | token `:15`; admin+ `:26` | R/W `invites` | `/admin/invites` |
| `/api/admin/commission-config` | POST | token `:14`; superadmin `:21` | W `settings/commission` | `/admin/commission` |
| `/api/admin/rewards-config` | GET, POST | token `:12`/`:45`; superadmin `:21`/`:54` | R/W `settings/rewards` | `/admin/settings/rewards` |

Every route verifies the ID token **before** any read or write, and re-reads `users/{uid}` for roles rather than trusting a token claim. No route is unauthenticated.

## Appendix C — Nav inventory

| Source | Link | Target exists? |
|---|---|---|
| Sidebar `:11,22,33,45` | `/`, `/products`, `/cart`, `/orders` | ✅ |
| Sidebar `:60,71,83,94,104` | `/store`, `/store/orders`, `/store/commissions`, `/store/rewards`, `/wallet` | ✅ |
| Sidebar `:117,130,141,156,167,180` | `/admin`, `/admin/products`, `/admin/orders`, `/admin/payouts`, `/admin/users`, `/admin/invites` | ✅ |
| Sidebar `:193,204` | `/admin/commission`, `/admin/settings/rewards` | ✅ |
| Sidebar `:307` | `/styleguide` | ✅ (should not be in prod nav) |
| **Sidebar `:322`** | **`/settings`** | ❌ **404** |
| MobileNav `:25,34,46` | `/`, `/products`, `/admin` | ✅ |
| MobileNav `:87,94,101,108,115` | `/store*`, `/wallet` | ✅ |
| MobileNav `:129,136,143,150,157` | `/admin/*` | ✅ |
| MobileNav `:173,180` | `/admin/commission`, `/admin/settings/rewards` | ✅ |
| **MobileNav `:192`** | **`/settings`** | ❌ **404** |
| **TopBar `:150`** | **`#profile`** | ❌ dead anchor |
| **TopBar `:157`** | **`#bank`** | ❌ dead anchor |
| TopBar `:169` | `router.replace("/login")` on sign-out | ✅ |
| AppShell `:20,23` | `/login`, `/login?profile=missing` | ✅ |
| `page.tsx:93,96,99` | `/products`, `/cart`, `/store` | ✅ |
| `admin/page.tsx:112` | `/admin/products` | ✅ |
| `cart:207` | `/checkout` | ✅ |
| `checkout:42,203,230,281` | `/cart`, `/products` | ✅ |
| `orders:103` | `/orders/{id}` | ✅ |
| `orders/[orderId]:80` | `/orders` | ✅ |
| `checkout/[productId]:112` | `/orders/{id}` | ✅ (but the route itself is dead) |

**Missing from MobileNav entirely:** `/cart`, `/orders`.
