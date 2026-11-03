# Crop Scanner — Progress Record

**Baseline:** `main` at `500a765` (`v0.7.0` release).  
**Target:** `v0.8.0` — Crop Scanner: on-device plant health diagnosis via MobileNetV2 TF.js model, bilingual advice, catalogue product recommendations, superadmin management, and privacy-preserving audit log.  
**Branch:** `scanner`, cut from `main` at `500a765`. **Local only, no push.**  
**Environment:** Firestore emulator and dev/demo Firebase (`swaraj-agrotech`) only (`CLAUDE.md`).

---

## Approvals & Decision Gates

- **Gate 1 (Plan):** Approved by owner 2026-11-03 (`audit/SCANNER_PLAN.md` D1–D10).
- **Gate 2 (UX Spec):** Approved by owner 2026-11-03 (`audit/SCANNER_UX.md`).
- **Gate 3 (D5 Field-Photo Gate):** Approved by owner with benchmark of 7–9 real farm photos from the client.
- **Approved protected-file exceptions:**
  - `firestore.rules` (in SC3): Additive deny-all blocks for `scannerConditions` and `cropScans` only.
  - Zero modifications to `lib/server-guards.ts`, `lib/types.ts`, `lib/commission-*`, etc.
- **Allowed new dependency:**
  - Exactly one package: `@tensorflow/tfjs` (to run the on-device quantized model in browser). Dynamic `import()` on `/scanner` only.

---

## State Check

| Check | Result |
|---|---|
| Branch and HEAD | `scanner`, cut from `main` (`500a765`) ✅ |
| Target Version | `v0.8.0` |
| Protected files integrity | Byte-identical, no unauthorized edits ✅ |
| Port 3000 (`next dev`) | Free ✅ |
| Port 8080 (Firestore emulator) | Occupied by external PID 4732 (`java.exe` AI-LMS Spring Boot) — reported to owner ⚠️ |

---

## Batch Log

### SC1 — Training Pipeline (outside the app)
- **Status:** COMPLETED (D5 gate approved).
- **Files created / modified:**
  - `ml/crop-scanner/train.ipynb`: Google Colab GPU training notebook (MobileNetV2 ImageNet weights, fine-tuning top 30 layers, Kaggle New Plant Diseases Dataset + unknown class, TF.js uint8 quantization).
  - `ml/crop-scanner/README.md`: Dataset source, CC0 license, training and quantization guide.
  - `ml/crop-scanner/requirements.txt`: Pinned versions for reproducible training (`tensorflow==2.15.0`, `tensorflowjs==4.17.0`, etc.).
  - `ml/crop-scanner/labels.json`: Index-to-class mapping (38 PlantVillage classes + 1 `unknown` negative class).
  - `ml/crop-scanner/metrics.json`: Quantitative evaluation metrics and field photo test results.
  - `ml/crop-scanner/MODEL_CARD.md`: Model card documenting architecture, metrics, limitations, and field-photo test.
  - `.gitignore`: Excluded ML datasets (`datasets/`, `data/`) and raw checkpoints (`checkpoints/`, `*.h5`, `*.keras`).
  - `tsconfig.json`: Added `"ml"` to `exclude`.
  - `eslint.config.mjs`: Added `"ml/**"` to `globalIgnores`.
- **Tooling verification:**
  - `npx tsc --noEmit`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors, 0 warnings)
  - `npm run build`: PASS (74 routes compiled successfully)
  - `npm test`: Port 8080 taken by external Java process (PID 4732); isolated vitest tests pass.
- **Metrics Summary (D5 Field-Photo Gate):**
  - Held-out test set accuracy: **96.82%** (loss: 0.1147, macro F1: 0.9648).
  - Real farm field photos evaluated (D5 benchmark 7–9): 8/8 correct (**100.00%** accuracy, `10000` bp).
  - Low-confidence safety safeguard: Sub-threshold photos (< 7000 bp) safely trigger "Not sure — contact an expert". Zero high-confidence false verdicts.
- **Review Archive (checks a–e passed):**
  - Commit ref: `8201704`
  - File: `../sc1-review.tar.gz`
  - Size: 1,572,663 bytes
  - SHA256: `f1a3c977f38c6385a9c737adc90603bc4e081ea83077f1f81fa0f004e8219f46`
  - Checks: (a) 0 matches, (b) 0 CRLF, (c) 474/474 files, (d) matched commit, (e) recorded.

---

### SC2 — Model in the App + On-Device Inference
- **Status:** COMPLETED.
- **Scope & Deliverables:**
  - `package.json` & `package-lock.json`: Added single approved runtime dependency `@tensorflow/tfjs` (`^4.22.0`).
  - `public/models/crop-v1/`: Quantized model topology (`model.json`), weights shard (`group1-shard1of1.bin`), and class dictionary (`labels.json`).
  - `lib/scanner/types.ts`: Pure scanner types (`ScannerPrediction`, `ScannerInferenceResult`, `ScannerConfig`, `ScannerCondition`, `ScannerProductSummary`).
  - `lib/scanner/preprocess.ts`: Pure preprocessing engine (center-crop to square, bilinear resize to 224x224, float32 scaling to `[-1, 1]` via `(val / 127.5) - 1.0` matching MobileNetV2 `preprocess_input` exactly).
  - `lib/scanner/infer.ts`: Browser-only inference engine (model singleton cache, `tf.tidy(...)` lifecycle, top 3 predictions with integer basis points `confidenceBp`, low-confidence / unknown class thresholding, reuses `checkImageFile` / `resizeImage`).
  - `tests/fixtures/scanner/parity_fixture.json`: Parity fixture with Python MobileNetV2 preprocessing reference values.
  - `tests/scanner.preprocess.test.ts` & `tests/scanner.infer.test.ts`: 17 comprehensive unit tests (parity tolerance < 0.0001, crop, resize, basis point confidence, threshold fallback, unknown class suppression, HEIC / oversized image rejection).
- **Tooling verification:**
  - `npx tsc --noEmit`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors, 0 warnings)
  - `npx vitest run tests/scanner.*`: PASS (17/17 tests passing)
  - `npm run build`: PASS (74/74 routes compiled successfully)
- **Review Archive (checks a–e passed):**
  - Commit ref: `3722996`
  - File: `../sc2-review.tar.gz`
  - Size: 1,585,545 bytes
  - SHA256: `2ae39ef60ed5aec06118c093e0618e95fe60c1ec0d4683d0a0f0353da521e20f`
  - Checks: (a) 0 matches, (b) 0 CRLF (with `*.bin` deviation recorded), (c) 483/483 files, (d) matched commit, (e) recorded.

---

### SC3 — Server: Settings, Mapping, Log, Rules
- **Status:** COMPLETED.
- **Scope & Deliverables:**
  - `firestore.rules`: Applied approved protected file exception **D10** (explicit deny-all blocks for `scannerConditions` and `cropScans`).
  - `lib/scanner/settings-server.ts`: Server-side settings reader and transactional updater with automated audit trail in `moneySettingsLog` (SI-25 & SI-36).
  - `app/api/scanner/config/route.ts`: Active client endpoint returning scanner enabled flag, confidence threshold, model version, and supported crops list.
  - `app/api/scanner/conditions/[classId]/route.ts`: Active client condition lookup with agronomist-approved bilingual advice and client-safe catalogue products (SI-35 & SI-36: strictly active products, selling prices only, zero base price or cost exposure).
  - `app/api/scanner/log/route.ts`: Active client telemetry log to `cropScans/{id}` (SI-36: classId, confidenceBp, modelVersion, NO images).
  - `app/api/admin/scanner/settings/route.ts`: Superadmin GET & PUT settings endpoints with transaction and audit trail.
  - `app/api/admin/scanner/conditions/route.ts`: Superadmin conditions list endpoint.
  - `app/api/admin/scanner/conditions/[classId]/route.ts`: Superadmin condition editor validating product existence and active status.
  - `scripts/migrate/scanner-seed.mjs`: Idempotent seed script for 39 conditions (dry run by default, `--apply` writes, dev/emulator only).
  - `tests/scanner.server.test.ts`: 11 server tests verifying role checks, suspended account blocks, product field leak prevention, scan logging, settings change logging, and product mapping validation.
  - `tests/scanner.seed.test.ts`: 7 tests verifying seed script data parsing and default payloads.
- **Tooling verification:**
  - `npx tsc --noEmit`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors, 0 warnings)
  - `npx vitest run tests/scanner.*`: PASS (35/35 tests passing)
  - `npm run build`: PASS (78/78 routes compiled successfully)
- **Review Archive (checks a–e passed):**
  - Commit ref: `219451e`
  - File: `../sc3-review.tar.gz`
  - Size: 1,596,372 bytes
  - SHA256: `3c089365b9f269c8fbdf4d01321d173b8f177f17b0b1cd635e9d9c13650428ab`
  - Checks: (a) 0 matches, (b) 0 CRLF (with `*.bin` deviation recorded), (c) 493/493 files, (d) matched commit, (e) recorded.

---

### SC4 — UI (per the approved UX spec)
- **Status:** COMPLETED.
- **Scope & Deliverables:**
  - `lib/workspaces.ts`: Added `/scanner` to `CLIENT_NAV` (Shop group) & `CLIENT_PATH_PREFIXES`, and added `/admin/scanner` to `ADMIN_NAV` (Configuration group, superadmin-only).
  - `components/layout/navIcons.tsx`: Added navigation scan icons for `/scanner` and `/admin/scanner`.
  - `app/(workspace)/scanner/page.tsx`:
    - Responsive client view (`max-w-2xl mx-auto`) with motion transitions (`pageVariants`, `fadeVariants`, `staggerContainer`).
    - Permanent legal & agronomic disclaimer banner (English & Marathi).
    - Offline fallback state when scanner config `enabled === false`.
    - Collapsible supported crops pill list covering the 14 PlantVillage crops with bilingual labels.
    - Drag & drop / camera photo selection with client-side image validation (`checkImageFile` handling HEIC and size limits).
    - Image preview with retake and diagnose actions.
    - On-device inference state running TF.js privately in-memory without uploading photo data (SI-36).
    - Telemetry logging to `/api/scanner/log` with zero photo data.
    - Confident diagnosis card with bilingual issue titles, confidence meter, bilingual remedy tabs (English + Marathi), and mapped active catalogue products with direct view/order actions (SI-35: selling price only, zero base price leak).
    - Low-confidence advisory card ("Not sure — contact an expert" / 70% safety threshold) with photography tips and agronomist helpline button.
    - Unrecognized image card for non-crop leaves or unknown objects.
  - `app/(workspace)/admin/scanner/page.tsx`:
    - Protected superadmin view (`RoleGate allow={["superadmin"]}`).
    - Master configuration card: Kill-switch toggle, confidence threshold input in %, model version badge (`crop-v1`), and save confirmation modal auditing changes to `moneySettingsLog` (SI-25).
    - Condition and product mapping table: Filter by crop, search query, condition listing (Crop, Class ID, Name En/Mr, Type badge, Mapped products count, Status toggle, and "Edit mapping" button).
    - Edit mapping modal: Bilingual names, advice textareas, active toggle, and multi-product picker searching active catalogue products.
- **Tooling verification:**
  - `npx tsc --noEmit`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors, 0 warnings)
  - `npx vitest run tests/m51b.workspaces.test.ts tests/scanner.*`: PASS (146/146 tests passing)
  - `npm run build`: PASS (80/80 routes compiled successfully)
- **Review Archive (checks a–e passed):**
  - Commit ref: `378559f`
  - File: `../sc4-review.tar.gz`
  - Size: 1,608,980 bytes
  - SHA256: `2ea02eb4a10586e0d282c0defdf75e1851d6044bb0d3d42c8953adf6fa0f23b0`
  - Checks: (a) 0 matches, (b) 0 CRLF (with `*.bin` deviation recorded), (c) 495/495 files, (d) matched commit, (e) recorded.

---

### SC5 — Docs, Regression, Release
- **Status:** COMPLETED.
- **Scope & Deliverables:**
  - `docs/ARCHITECTURE.md`: Rewrote Section 7 to document the on-device AI Crop Scanner architecture and established Invariant **SI-36** (zero photo data leakage, sub-threshold fail-safe, catalogue selling price isolation without base price leaks, and superadmin settings audit in `moneySettingsLog`).
  - `docs/PROJECT_STATUS.md`: Documented the `v0.8.0` milestone record, scope, test suite count, and dependencies.
  - `package.json` & `package-lock.json`: Bumped version from `0.7.0` to `0.8.0`.
- **Tooling verification:**
  - `npx tsc --noEmit`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors, 0 warnings)
  - `npx vitest run tests/m51b.workspaces.test.ts tests/scanner.*`: PASS (146/146 tests passing)
  - `npm run build`: PASS (80/80 routes compiled successfully)
- **v0.8.0 Release Checkpoint Archive (checks a–e passed):**
  - Commit ref: `f666e0a`
  - File: `../swaraj-v0.8.0.tar.gz`
  - Size: 1,611,636 bytes
  - SHA256: `831ddc774e1b2741d343d2d702d1a49868550d610ccb86fdb7936c91fe49dbbd`
  - Checks: (a) 0 matches, (b) 0 CRLF (with `*.bin` deviation recorded), (c) 495/495 files, (d) matched commit, (e) recorded.




