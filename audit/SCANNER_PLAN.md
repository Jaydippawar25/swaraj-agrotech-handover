# Crop Scanner (Own On-Device Model) — Implementation Plan

**Status:** DRAFT — for owner review and approval.
**Revision:** 1
**Baseline:** `main` at `500a765` (version `0.7.0`).
**Branch:** `scanner` (to be cut from `main`).
**Target:** `v0.8.0` (development/demo checkpoint).
**Environment:** Firestore emulator + dev Firebase project (`swaraj-agrotech`) only. The environment boundary in `CLAUDE.md` applies in full.

---

## 0. Instructions to the Implementer

1. **A fresh session** reads `CLAUDE.md`, `AGENTS.md`, `docs/HANDOVER.md`, `docs/PROJECT_STATUS.md`, `docs/ARCHITECTURE.md`, this plan, and `audit/SCANNER_UX.md`.
2. Work on branch `scanner`. Implement the batches in exact order: **SC1 → SC2 → SC3 → SC4 → SC5**.
3. **Owner Approval Gates (Strict):**
   - **Gate 1 (Plan):** STOP after this plan (`audit/SCANNER_PLAN.md`) until the owner approves D1–D10.
   - **Gate 2 (UX Spec):** STOP after `audit/SCANNER_UX.md` until the owner approves UI structure and copy.
   - **Gate 3 (Model Field Test — D5):** STOP after batch SC1 with metrics on 20–30 real farm photos before packaging the model into the app.
   - **Gate 4 (Release QA):** STOP after SC5 with the final regression and owner QA checklist before tagging.
4. **No UI code before owner approves `audit/SCANNER_UX.md`.**
5. **Dependencies:** Exactly **one** new npm package: `@tensorflow/tfjs` (loaded dynamically with `import()` on the scanner page only). No other dependency added without prior written approval.
6. **Zero Image Uploads:** Images **never** leave the client device. No upload, no Storage write, no leaf image stored in Firestore.
7. **Money & Base Price Invariants:** No product cost or base price reaches the scanner. Recommends only active, catalogue products mapped by the superadmin and approved by the agronomist.
8. **Protected files:** No protected file (`docs/HANDOVER.md` §5) may be edited, with the sole exception of `firestore.rules` under D10 (deny-all blocks for `scannerConditions` and `cropScans`). `lib/server-guards.ts` is imported only, never modified. New types go to `lib/scanner/types.ts`, never `lib/types.ts`.
9. **Review archive at the end of every batch:** Built with `git archive` from the committed tree, written outside the repository, checked with checks (a)–(e) from `audit/M6_PLAN.md` §0 item 6 (with `*.bin` added to binary exclusions for model shards).
10. **No `git push` of any kind** without explicit owner direction.

---

## 1. Owner Decisions (D1–D10)

| # | Decision | Options | Recommended |
|---|---|---|---|
| **D1** | **Model Architecture** | **(a)** Reverse ARCHITECTURE §7 ("third-party service, not a custom model") and build our own model running in the browser with TensorFlow.js.<br>**(b)** Stick to third-party vision API (Claude/Gemini/Kindwise). | **(a) Yes.** Client-side model ensures zero per-scan API costs, complete user privacy (leaf photos never leave the phone), works under spotty farm connectivity, and gives Swaraj proprietary IP. |
| **D2** | **Roadmap Placement** | **(a)** Advance Crop Scanner from v1.1 to the next checkpoint (**`v0.8.0`**).<br>**(b)** Keep in v1.1 post-launch. | **(a) Yes.** Delivers core farmer value immediately before public launch. |
| **D3** | **Who Can Scan** | **(a)** Any active account with the `client` role (includes Admin + client).<br>**(b)** Only Superadmin.<br>**(c)** Public visitors without login. | **(a).** Direct client benefit; requiring active sign-in prevents bot abuse and allows personalized product recommendations. |
| **D4** | **Launch Scope** | **(a)** "Beta – supported crops" (the 14 PlantVillage crops: Apple, Blueberry, Cherry, Corn, Grape, Orange, Peach, Bell Pepper, Potato, Raspberry, Soybean, Squash, Strawberry, Tomato — 38 classes), list displayed before scanning.<br>**(b)** All Indian agricultural crops (requires custom field dataset). | **(a).** Reliable, proven benchmark dataset for Phase 1 Beta; clear crop selection prevents misdiagnosis on unsupported plants. |
| **D5** | **Go / No-Go Accuracy Gate** | **(a)** Model ships only if it reaches owner-set benchmark accuracy on 20–30 real farm photos from the client.<br>**(b)** Ship based on validation set metrics alone. | **(a).** Crucial agronomic safety check to prevent field failure under real outdoor lighting and phone cameras. |
| **D6** | **Confidence Threshold** | **(a)** `7000` bp (70.00%), superadmin-adjustable; below threshold → "Not sure — contact an agronomist".<br>**(b)** Fixed 5000 bp (50%).<br>**(c)** No threshold. | **(a).** Standard agricultural diagnostic safety margin; prevents false positive treatment advice. |
| **D7** | **Scan Logging** | **(a)** Log scan record in `cropScans/{id}`: `{ uid, classId, confidenceBp, modelVersion, createdAt }` (NO image).<br>**(b)** No logging at all. | **(a).** Generates valuable regional pest/disease frequency analytics without compromising image privacy. |
| **D8** | **Output Languages** | **(a)** English + Marathi (names and advice).<br>**(b)** English only.<br>**(c)** English + Hindi + Marathi. | **(a).** Perfectly tailored to Swaraj Agrotech's core farming member base in Maharashtra. |
| **D9** | **Product Mapping Approval** | **(a)** The client's agronomist approves every condition → product link before go-live.<br>**(b)** Automatic keyword matching. | **(a).** Prevents inappropriate chemical/organic recommendations and protects farmer crops. |
| **D10** | **Protected-File Exception** | **(a)** Approve one minimal exception in `firestore.rules`: add explicit deny-all blocks for `scannerConditions` and `cropScans`.<br>**(b)** Rely solely on the catch-all deny rule at the bottom of `firestore.rules`. | **(a).** Explicit deny blocks make the security boundary unmistakable and satisfy strict audit compliance. |

---

## 2. Codebase Inventory & Current State

| Component | Current State (`v0.7.0`) | Impact for Crop Scanner |
|---|---|---|
| **Dependencies** | No ML packages in `package.json`. | Add `@tensorflow/tfjs` as single new runtime dependency. |
| **Protected Files** | `lib/server-guards.ts`, `lib/types.ts`, `firestore.rules`, etc. strictly guarded. | `lib/server-guards.ts` imported only. All new types in `lib/scanner/types.ts`. One approved exception for `firestore.rules` (D10). |
| **Catalogue Exposure** | `products/{id}` exposes public fields; `productCosts/{id}` is server-only (SI-35). | Scanner conditions endpoint returns only active products with public client fields (names, image, sizes, selling price); never base price or cost. |
| **Settings & Logs** | `moneySettingsLog` tracks settings changes with before/after snapshots (SI-25). | Scanner settings writes will be logged to `moneySettingsLog` via `lib/scanner/settings-server.ts`. |
| **Image Handling** | `lib/uploads/image-client.ts` decodes EXIF, handles HEIC warnings, and resizes. | Reused on the client to prepare leaf images for TensorFlow.js tensors without re-uploading. |

---

## 3. Architecture & Technical Design

### A. ML Training Pipeline (`ml/crop-scanner/`)
- **Dataset:** Kaggle New Plant Diseases Dataset (`vipoooool/new-plant-diseases-dataset`): 87,000+ images, 38 crop disease classes across 14 crops + an added **`unknown`** class (non-leaf background images and out-of-domain photos).
- **Split:** Train / Validation split from train directory; official `valid` folder kept as the untouched evaluation test set.
- **Model Architecture:** MobileNetV2 (ImageNet pre-trained backbone) with input dimensions 224×224×3.
  - Transfer learning: Freeze base features, train dense classification head with Dropout (0.3).
  - Fine-tuning: Unfreeze top 30 convolutional layers with a low learning rate (`1e-5`).
- **Quantization & Export:** Convert Keras model via `tensorflowjs_converter` with uint8 quantization. Target shard size: < 15 MB total for fast browser caching.
- **Artifacts Generated:**
  - `metrics.json` (per-class precision, recall, top-1 accuracy, confusion matrix)
  - `labels.json` (class index → classId mapping)
  - `MODEL_CARD.md` (architecture, training methodology, evaluation on clean and field photos)
  - Web model folder `public/models/crop-v1/` (`model.json` + binary weight shards)

### B. Client-Side Inference Engine (`lib/scanner/`)
1. **Model Loading:** Dynamic import of `@tensorflow/tfjs` when `/scanner` mounts. Model loaded via `tf.loadGraphModel('/models/crop-v1/model.json')` and cached in memory.
2. **Preprocessing (`lib/scanner/preprocess.ts`):**
   - Decodes image from HTMLImageElement / HTMLCanvasElement.
   - Center-crops image to square aspect ratio (1:1).
   - Resizes via bilinear interpolation to 224×224.
   - **Normalization:** Scaled to `[-1, 1]` using `tf.sub(tf.div(tensor, 127.5), 1.0)`, matching MobileNetV2 standard preprocessing.
3. **Inference (`lib/scanner/infer.ts`):**
   - Executed inside `tf.tidy()` to prevent GPU/WebGL memory leaks.
   - Computes softmax probabilities.
   - Extracts top 3 predictions: `{ classId, confidenceBp }`.
   - If top prediction is `unknown` or confidence < `minConfidenceBp` (7000 bp), result flags as `uncertain: true`.

### C. Server-Side Data Model & APIs
- **`settings/scanner`:**
  ```ts
  {
    enabled: boolean;          // Master kill-switch
    minConfidenceBp: number;   // Default 7000 (70%)
    modelVersion: string;      // "crop-v1"
    updatedAt: Timestamp;
    updatedBy: string;
  }
  ```
- **`scannerConditions/{classId}` (e.g. `tomato_early_blight`):**
  ```ts
  {
    classId: string;
    crop: string;
    nameEn: string;
    nameMr: string;
    adviceEn: string;
    adviceMr: string;
    productIds: string[];      // Mapped catalogue products
    isHealthy: boolean;
    active: boolean;
    updatedAt: Timestamp;
    updatedBy: string;
  }
  ```
- **`cropScans/{id}` (Audit log if D7 approved):**
  ```ts
  {
    id: string;
    uid: string;
    classId: string;
    confidenceBp: number;
    modelVersion: string;
    createdAt: Timestamp;
  }
  ```

#### API Endpoints
- `GET /api/scanner/config` — Returns `{ enabled, minConfidenceBp, modelVersion, supportedCrops }`. Guard: active client.
- `GET /api/scanner/conditions/[classId]` — Returns condition details (names, advice, and safe active catalogue products). Guard: active client.
- `POST /api/scanner/log` — Logs scan event. Validates classId and confidence. Guard: active client.
- `GET /api/admin/scanner/settings` & `PUT /api/admin/scanner/settings` — Guard: superadmin only. Logs to `moneySettingsLog`.
- `GET /api/admin/scanner/conditions` & `PUT /api/admin/scanner/conditions/[classId]` — Guard: superadmin only. Validates product IDs exist and are active.

---

## 4. Invariants

- **SI-1 to SI-34:** All existing invariants preserved unchanged.
- **SI-35 (Existing):** Base prices are private (retained as defined in `v0.7.0`).
- **SI-36 (New — Crop Scanner Integrity):**
  1. Leaf photos **never leave the device** (no storage upload, no image bytes sent to any backend or third-party service).
  2. Only active catalogue products mapped by a superadmin and approved by the agronomist may be recommended.
  3. No product cost or base price ever reaches the scanner interface or API responses.
  4. Scanner settings changes are restricted to superadmins and audited in `moneySettingsLog`.
  5. Scans below the confidence threshold (`minConfidenceBp`) or classified as unknown must yield an uncertain advisory status directing the user to an expert.

---

## 5. Protected Files Exceptions

In accordance with `docs/HANDOVER.md` §5 and decision D10:
- **`firestore.rules`:** Approved for additive deny-all blocks for `scannerConditions` and `cropScans`:
  ```javascript
  match /scannerConditions/{id} {
    allow read, write: if false;
  }
  match /cropScans/{id} {
    allow read, write: if false;
  }
  ```
- All other protected files (auth, checkout, commission engine, money routes, server guards) remain **strictly untouched**.

---

## 6. Implementation Batches

```mermaid
flowchart LR
    SC1["SC1: ML Pipeline\n(Colab / Notebook)"] --> Gate5{"D5: Field Gate\n(Accuracy Check)"}
    Gate5 -- Passed --> SC2["SC2: Model in App\n& Client Inference"]
    SC2 --> SC3["SC3: Server APIs,\nRules & Seed"]
    SC3 --> SC4["SC4: User Interface\n(/scanner & admin)"]
    SC4 --> SC5["SC5: Docs, QA\n& Release Checkpoint"]
```

### Batch SC1 — Training Pipeline (Outside the App)
- Files: `ml/crop-scanner/train.ipynb`, `ml/crop-scanner/README.md`, `ml/crop-scanner/requirements.txt`.
- Notebook trains MobileNetV2 on Kaggle PlantVillage + unknown class, exports TF.js graph model.
- Evaluates on test split and 20–30 real client farm photos.
- **STOP for Owner Gate (D5):** Present `metrics.json`, confusion matrix, and farm photo test results to owner.

### Batch SC2 — Model Packaging & On-Device Inference
- Files:
  - `public/models/crop-v1/` (`model.json`, shards, `labels.json`)
  - `lib/scanner/types.ts`
  - `lib/scanner/preprocess.ts`
  - `lib/scanner/infer.ts`
- Tests: `tests/scanner.preprocess.test.ts`, `tests/scanner.parity.test.ts` (verifies JS tensor output matches Python reference within tolerance).

### Batch SC3 — Server: Settings, Conditions Mapping, Log & Rules
- Files:
  - `lib/scanner/settings-server.ts`
  - `app/api/scanner/config/route.ts`
  - `app/api/scanner/conditions/[classId]/route.ts`
  - `app/api/scanner/log/route.ts`
  - `app/api/admin/scanner/settings/route.ts`
  - `app/api/admin/scanner/conditions/route.ts`
  - `app/api/admin/scanner/conditions/[classId]/route.ts`
  - `scripts/migrate/scanner-seed.mjs`
  - `firestore.rules` (D10 exception)
- Tests: `tests/scanner.rules.test.ts`, `tests/scanner.api.test.ts`, `tests/scanner.leak.test.ts` (asserts base price / cost never present).

### Batch SC4 — User Interface (per Approved UX Spec)
- Files:
  - `app/(workspace)/scanner/page.tsx`
  - `app/(workspace)/admin/scanner/page.tsx`
  - `components/scanner/` (`ScannerCamera.tsx`, `ScannerResult.tsx`, `CropSelector.tsx`, `Disclaimer.tsx`)
  - `lib/workspaces.ts` (navigation entries for client & superadmin)

### Batch SC5 — Documentation, Regression & Release
- Files:
  - `docs/ARCHITECTURE.md` (§7 rewritten, SI-36 added)
  - `docs/PROJECT_STATUS.md` (roadmap updated)
  - `docs/HANDOVER.md`
  - `README.md`
  - `audit/SCANNER_CHANGELOG.md`
  - Version bump to `0.8.0` in `package.json`
- Final full regression test pass (`npm test`, `npm run lint`, `npm run build`).
- Build review checkpoint archive with `git archive`.

---

## 7. Test Strategy

1. **Preprocessing Unit Tests:** Verify aspect-ratio preservation, center cropping, bilinear scaling to 224×224, and range normalization `[-1, 1]`.
2. **Parity Test:** Execute inference against fixed reference leaf image; verify output logits match Python script within `1e-3`.
3. **Security Rules Tests:** Prove client SDK direct reads/writes to `scannerConditions` and `cropScans` are denied.
4. **Data Privacy & Leak Tests:** Scan responses from `/api/scanner/conditions/[classId]` and verify zero occurrences of `basePrice`, `basePricePaise`, or `productCosts`.
5. **Role & Guard Tests:** Confirm active client access for scanner routes, superadmin-only access for admin scanner routes, and immediate 403 refusal for suspended accounts.
