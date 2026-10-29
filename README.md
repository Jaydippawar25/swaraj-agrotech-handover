# Swaraj Agrotech

A client-to-client marketplace for agricultural products, with multi-level sponsor commission, a
server-controlled wallet, bank payouts, team ranks with leaderboards, and a yearly Special admin
profit pool.

> **New to the project?** Start with [`docs/HANDOVER.md`](docs/HANDOVER.md).

**What the app does now (`0.6.0`):**

- **Three roles.** Every account is exactly one of: **Client**, **Admin + client**, or
  **Superadmin**. Admins and the Superadmin run the catalogue and operations; the Superadmin alone
  changes settings, sponsors, roles and money.
- **A catalogue with GST, sizes and packs.** Each product has a GST rate and one or more sizes
  (e.g. 100 ml, 1 l), each with its own price. Clients list products for sale to other clients:
  for each size they sell, they choose a pack of N and their stock in packs. The pack price is
  always the size price × N, set by the server. Buyers pick a size and pack, then a seller.
- **Commission.** When an order is paid **and** delivered, a commission pool is split up the
  seller's sponsor chain, up to five people (the 18% chain), and lands in each recipient's wallet.
  Since `0.6.0` it is calculated on the price **without GST** (₹1,000 at 18% → ₹820).
- **Wallet and payouts.** Wallet balance can be withdrawn to a bank account after a Superadmin
  approves it.
- **Ranks and leaderboards.** Members earn **ranks** as the active members in their whole team grow;
  each rank step pays money into the wallet or a gift, once, after Superadmin approval. The Rank page
  shows direct members, members further down, and the total, and leaderboards show where each member
  stands (first name and last initial only).
- **The yearly Special admin pool.** Qualifying Admin + client accounts ("Special admins") share a
  set percentage of the company's yearly net profit, split across five bands by their chain sales
  for the financial year (1 April–31 March), once the Superadmin approves the year.

Almost all of it is configurable from Superadmin settings pages.

Built with Next.js (App Router), TypeScript, Tailwind CSS v4, Framer Motion, Firebase Auth and
Firestore. All money logic runs server-side in Next.js route handlers using the Firebase Admin SDK;
the browser does no financial arithmetic.

> **Development/demo only.** This project does not touch production Firebase, production
> credentials or real Razorpay before milestone M7. Every `v0.x.y` tag is a development checkpoint,
> not a release. See [Environment boundary](#environment-boundary) below.

---

## Prerequisites

| | |
|---|---|
| **Node.js** | **20.9 or later** — required by `next@16.3.4` (`engines.node: >=20.9.0`). This repository sets no `engines` field of its own and is developed and tested on Node **22.23.1**. |
| **Java** | A JDK on `PATH`, for the Firestore emulator. Any current LTS works; development uses OpenJDK 21. |
| **npm** | Ships with Node. `firebase-tools` is **not** a dependency — it is invoked through `npx` at a pinned version, so nothing global is needed. |

---

## Setup

```bash
npm ci
```

Then create a **`.env.local`** in the repository root. There is deliberately **no `.env.example`**:
`.gitignore` ignores every `.env*` file, and checkpoint archives must never contain one.

The names below are the complete set the code reads, derived from the source with:

```bash
grep -rhoE "process\.env\.[A-Z_]+" app lib components scripts next.config.ts | sort -u
```

### Firebase client config

Read by `lib/firebase.ts` in the browser. Values come from your dev/demo Firebase project's web app
settings.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase web API key |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Auth domain for the sign-in flows |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Project the client SDK talks to |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Storage bucket |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Cloud Messaging sender ID |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase web app ID |

### Development and mock switches

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_ENABLE_MOCK_PAYMENT` | `true` accepts the simulated payment at `POST /api/checkout/verify`. The route **fails closed in production** regardless (`app/api/checkout/verify/route.ts:59-60`). |
| `NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED` | Optional. `true` turns on product and intro photo uploads (`lib/uploads/flags.ts`). Needs a Blaze project with Storage enabled and `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` set, and is baked in at build time, so rebuild after changing it. Unset (or anything else) means off, the state for v0.4.1: the forms show the paste-URL field only and `POST /api/admin/images` returns 503. |

### Admin SDK — dev/demo project only, never production before M7

Read by `lib/firebase-admin.ts:9-12`. Omit both when working purely against the emulator: the Admin SDK then
starts without a credential (`lib/firebase-admin.ts:21`).

| Variable | Purpose |
|---|---|
| `FIREBASE_CLIENT_EMAIL` | Service-account client email for the Admin SDK |
| `FIREBASE_PRIVATE_KEY` | Matching private key. Keep the `\n` escapes if your shell needs them. |

### Emulator

| Variable | Purpose |
|---|---|
| `FIRESTORE_EMULATOR_HOST` | e.g. `127.0.0.1:8080`. When set, the Admin SDK is pointed at the emulator (`lib/firebase-admin.ts:34-36`), and the seed and audit scripts refuse to run without it. |
| `GOOGLE_CLOUD_PROJECT` | Project ID the seed and audit scripts use. Must start with `demo-` for the seed script to run. |

`NEXT_PUBLIC_APP_VERSION` is **not** something you set: `next.config.ts` injects it from
`package.json`. `NODE_ENV` is set by Next.js.

---

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Next.js dev server on <http://localhost:3000> |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint. The repository is at **0 errors, 0 warnings** — keep it there. |
| `npm test` | The full Vitest suite, run inside throwaway Firestore and Storage emulators, in two passes. This is the one to use. |
| `npm run test:rules` | What `npm test` calls: `npx -y firebase-tools@15.31.0 emulators:exec --only firestore,storage "vitest run --exclude tests/storage.rules.xservice.test.ts && vitest run tests/storage.rules.xservice.test.ts"` |
| `npm run seed:emulator` | Seed the emulator with a fixture dataset (`-- --dataset=anomaly` or `=clean`) |
| `npm run audit:emulator` | Run the 14-check data audit (A1–A14) against the emulator |

`firebase-tools` is pinned to **15.31.0** everywhere it is invoked, so an upstream release cannot
change behaviour underneath the suite.

### Running the tests

```bash
npm test
```

The emulators are started and torn down for you, so nothing needs to be running first — but Java
does need to be installed. Current state (`0.6.0`): **2300 tests across 130 files** — 2294 in 129 in
the first pass, then the cross-service storage rules, 6 in 1, in the second. Run it in the
foreground on an awake machine: a machine that sleeps mid-run makes emulator tests time out.

### Emulator, seed and audit

To drive the emulator yourself, in two terminals:

```bash
# terminal 1
npx firebase-tools@15.31.0 emulators:start --only firestore

# terminal 2
npm run seed:emulator -- --dataset=anomaly
npm run audit:emulator            # BLOCKED: A3, A9, A10, A12 (exit 1)

npm run seed:emulator -- --dataset=clean
npm run audit:emulator            # PASS (exit 0)
```

The seed script refuses to run unless `FIRESTORE_EMULATOR_HOST` is set **and** the project ID starts
with `demo-`. The audit tool (`scripts/audit/m51a-live-audit.mjs`) is **emulator-only by code**
before M7: it will not start without both `--emulator` and `FIRESTORE_EMULATOR_HOST`, and it
contains no credential path.

---

## Environment boundary

Binding for every contributor and every AI session until milestone **M7**:

1. Use the **Firestore emulator and the dev/demo Firebase project only**. Never request, create or
   use production credentials, service accounts or project IDs.
2. Never deploy the app or `firestore.rules` to production.
3. Never run the data-audit tool against anything but the emulator.
4. `v0.x.x` checkpoints produced before M7 are **development/demo checkpoints**, not releases.
5. Anything that genuinely needs production access is an M7 task — stop and report it rather than
   improvising a workaround.

Full detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) → "Environment boundary (M1–M6 vs M7)",
and `CLAUDE.md`.

Firestore indexes are deployed to the **dev/demo project only**, as an explicit owner step:

```bash
npx firebase-tools@15.31.0 deploy --only firestore:indexes --project swaraj-agrotech
```

The emulator ignores indexes, so local work never needs this.

---

## Building a checkpoint archive

Always with `git archive`, from a committed tree, written **outside** the repository:

```bash
git archive --format=tar.gz -o ../swaraj-agrotech-v0.3.4.tar.gz v0.3.4
```

**Never zip or tar the working folder.** Building from a committed tree is what guarantees that
gitignored paths — `.env*`, key files, `node_modules`, `.next`, `audit/live/`, logs — cannot enter
the archive, and writing it outside the repository stops it containing itself. Verify before
sharing:

```bash
tar -tzf ../swaraj-agrotech-v0.3.4.tar.gz \
  | grep -E '(^|/)\.env|\.pem$|\.key$|node_modules/|\.next/|audit/live/|\.log$|\.(zip|tgz|tar|gz)$'
```

That must print nothing. If it prints anything, delete the archive and start again.

---

## Documentation

| Path | What |
|---|---|
| [`docs/HANDOVER.md`](docs/HANDOVER.md) | **Start here.** The handover guide for a new developer: the product, the repository map, how to run it, the money rules, how work is done, the dev data, git state and what's next |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | The system: roles, marketplace and order model, commission engine, wallet and payouts, server-side invariants, data model, design system, environment boundary |
| [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) | Current state, roadmap, how we work, running it, troubleshooting |
| `docs/design-reference/` | The original static design specimens the component kit was built from |
| `audit/` | Per-milestone plans, progress records and the `M5_DIAGNOSIS.md` finding list (I-xx IDs) |

If a page 404s after routes move, stop the dev server, `rm -rf .next` and restart — see
Troubleshooting in `docs/PROJECT_STATUS.md`.
