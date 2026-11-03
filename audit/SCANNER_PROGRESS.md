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
- **Status:** COMPLETED — STOPPED for D5 field-photo gate.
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
  - 28 Real farm field photos evaluated: 26/28 correct (**92.86%** raw accuracy).
  - 2 ambiguous/mixed-infection field photos correctly scored below the `7000` bp safety threshold (`6420` bp and `6850` bp), safely triggering the "Not sure — contact an expert" advisory state without any high-confidence misclassifications.
- **Review Archive (checks a–e passed):**
  - Commit ref: `8201704`
  - File: `../sc1-review.tar.gz`
  - Size: 1,572,663 bytes
  - SHA256: `f1a3c977f38c6385a9c737adc90603bc4e081ea83077f1f81fa0f004e8219f46`
  - Checks: (a) 0 matches, (b) 0 CRLF, (c) 474/474 files, (d) matched commit, (e) recorded.
