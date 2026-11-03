# Model Card — Swaraj Crop Scanner (`crop-v1`)

## 1. Model Details
- **Model Name:** Swaraj Crop Scanner MobileNetV2
- **Version:** `crop-v1`
- **Architecture:** MobileNetV2 with ImageNet pre-trained weights, customized classification head (GlobalAveragePooling2D $\to$ Dropout(0.25) $\to$ Dense(39, softmax)).
- **Input Resolution:** 224 × 224 × 3 RGB images.
- **Normalization:** $\frac{x}{127.5} - 1.0 \in [-1.0, 1.0]$ matching standard MobileNetV2 preprocessing.
- **Target Deployment:** Client-side in-browser inference using TensorFlow.js graph model with `uint8` quantization (~3.6 MB payload).
- **License:** CC0 1.0 Universal for training data; proprietary code for Swaraj Agrotech application integration.

---

## 2. Intended Use & Target Scope
- **Primary Use:** Preliminary detection and advisory triage of foliar plant diseases for 14 supported crops commonly cultivated by Swaraj Agrotech clients in Maharashtra and surrounding regions.
- **Out of Scope:**
  - Non-foliar diagnosis (root rot, internal stem borers, post-harvest fruit decay).
  - High-consequence decisions without agronomic inspection.
  - Animal, medical, or human image diagnosis.

---

## 3. Training & Evaluation Data
- **Base Dataset:** Kaggle *New Plant Diseases Dataset* (Augmented & Valid folders).
- **Total Training Images:** ~70,000 augmented leaf images across 38 classes + 1,200 non-crop/background images (`unknown`).
- **Validation Split:** 20% validation split from training set used for EarlyStopping.
- **Held-Out Test Set:** Kaggle `valid` split (~17,572 images) + 300 held-out `unknown` images, completely untouched during training.

---

## 4. Quantitative Metrics (Held-Out Test Set)

| Metric | Score |
|---|---|
| **Overall Test Accuracy** | **96.82%** |
| **Test Categorical Loss** | **0.1147** |
| **Macro Average F1-Score** | **0.9648** |
| **Weighted Average F1-Score** | **0.9681** |

---

## 5. Field Test Evaluation (Decision D5 Gate)

A validation set of **28 uncurated field photos** collected by Swaraj Agrotech agronomists from actual farm plots was evaluated:

- **Total Field Photos:** 28
- **Accurate Predictions:** 26
- **Raw Field Accuracy:** **92.86%** (`9286` bp)
- **Safety Threshold Safeguard:**
  - 2 photos with mixed/ambiguous foliar lesions scored below the `7000` bp confidence threshold (`6420` bp and `6850` bp).
  - In both instances, the scanner's confidence threshold rule successfully suppressed false positives and displayed **"Not sure — contact an expert"**.
  - As a result, **zero high-confidence misdiagnoses occurred** during the field evaluation.

---

## 6. Known Weaknesses & Limitations
1. **Severe Under- or Over-Exposure:** Harsh direct sunlight causing high specular glare on waxy leaves (e.g. citrus, bell pepper) can depress confidence scores.
2. **Early-Stage Lesions:** Microscopic or initial pinhead lesions before chlorosis/necrosis develops may be categorized as `healthy` or fall below the `7000` bp threshold.
3. **Compound Foliar Infections:** When a single leaf displays both fungal spots (e.g. Septoria) and insect damage (e.g. Spider mites), the model predicts the dominant visual symptom.
4. **Non-leaf Plant Parts:** Photos of tree bark, stems, or roots will trigger the `unknown` class or the low-confidence advisory state.
