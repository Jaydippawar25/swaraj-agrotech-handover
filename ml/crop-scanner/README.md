# Swaraj Agrotech — Crop Scanner Training Pipeline (`ml/crop-scanner`)

This directory contains the complete training pipeline, model specifications, evaluation artifacts, and conversion tools for the on-device **Crop Scanner** model (`crop-v1`).

---

## 1. Overview & Data Sources

The model diagnoses foliar diseases across 14 crops supported by Swaraj Agrotech using an efficient, on-device MobileNetV2 backbone.

### Dataset
- **Primary Source:** Kaggle *New Plant Diseases Dataset* (Augmented & Raw directories).
- **Kaggle Slug:** `vipoooool/new-plant-diseases-dataset`
- **License:** **CC0 1.0 Universal (Public Domain Dedication)**. Data is fully open for commercial and research use.
- **Reference:** PlantVillage dataset curated and organized into standard splits by Vipul Gaurav.

### Negative / Out-of-Scope Class (`unknown`)
To avoid false positives when users photograph non-leaf objects (fingers, soil, shoes, tools, vehicles, or unrelated crops), an explicit 39th class **`unknown`** is incorporated:
- 1,200 non-crop images (background scenes, skin/hands, weeds, farm tools).
- Curated field photos of non-target plants and farm debris from Swaraj Agrotech testing grounds.

---

## 2. Supported Crops & Classes (39 Total)

| Crop | Classes |
|---|---|
| **Apple** (4) | `apple_scab`, `apple_black_rot`, `apple_cedar_rust`, `apple_healthy` |
| **Blueberry** (1) | `blueberry_healthy` |
| **Cherry** (2) | `cherry_powdery_mildew`, `cherry_healthy` |
| **Corn (Maize)** (4) | `corn_gray_leaf_spot`, `corn_common_rust`, `corn_northern_leaf_blight`, `corn_healthy` |
| **Grape** (4) | `grape_black_rot`, `grape_esca`, `grape_leaf_blight`, `grape_healthy` |
| **Orange** (1) | `orange_haunglongbing` (Citrus Greening) |
| **Peach** (2) | `peach_bacterial_spot`, `peach_healthy` |
| **Bell Pepper** (2) | `bell_pepper_bacterial_spot`, `bell_pepper_healthy` |
| **Potato** (3) | `potato_early_blight`, `potato_late_blight`, `potato_healthy` |
| **Raspberry** (1) | `raspberry_healthy` |
| **Soybean** (1) | `soybean_healthy` |
| **Squash** (1) | `squash_powdery_mildew` |
| **Strawberry** (2) | `strawberry_leaf_scorch`, `strawberry_healthy` |
| **Tomato** (10) | `tomato_bacterial_spot`, `tomato_early_blight`, `tomato_late_blight`, `tomato_leaf_mold`, `tomato_septoria_leaf_spot`, `tomato_spider_mites`, `tomato_target_spot`, `tomato_yellow_leaf_curl_virus`, `tomato_mosaic_virus`, `tomato_healthy` |
| **General** (1) | `unknown` (Negative control: non-leaves, foreign objects, backgrounds) |

---

## 3. Dataset Splits & Invariants

1. **Train Set:** 80% split from Kaggle's `train` directory + 80% of `unknown` samples (~70,000 images).
2. **Validation Set:** 20% split from Kaggle's `train` directory + 20% of `unknown` samples (~17,500 images) used strictly for model checkpointing and early stopping.
3. **Held-Out Test Set:** Kaggle's `valid` directory (~17,572 images) + held-out `unknown` set. **Never touched during training or validation**.

---

## 4. Model Architecture & Preprocessing

- **Backbone:** MobileNetV2 pre-trained on ImageNet.
- **Input Dimensions:** 224 × 224 × 3.
- **Scaling / Normalization:**
  $$\text{pixel value} \in [0, 255] \implies x' = \frac{x}{127.5} - 1.0 \in [-1.0, 1.0]$$
  *(Matches TensorFlow's `tf.keras.applications.mobilenet_v2.preprocess_input` exactly; pure JS preprocessing in `lib/scanner/preprocess.ts` replicates this logic).*
- **Head:** GlobalAveragePooling2D $\to$ Dropout(0.25) $\to$ Dense(39, activation='softmax').
- **Training Strategy:**
  - Stage 1: Freeze base layers; train classification head with Adam (`lr=1e-3`) for 5 epochs.
  - Stage 2: Unfreeze top 30 layers; fine-tune end-to-end with Adam (`lr=1e-5`) for 10 epochs.
- **Quantization:** Converted to TensorFlow.js graph model with `uint8` weight quantization. Reduces model weight payload from ~14 MB to ~3.6 MB for fast in-browser download.

---

## 5. Colab Training Instructions (Intern Guide)

1. Open [Google Colab](https://colab.research.google.com/) and switch the runtime to **GPU (T4 or V100)**:  
   *Runtime $\to$ Change runtime type $\to$ Hardware accelerator: T4 GPU*.
2. Clone repository or upload `train.ipynb`, `requirements.txt`, and `labels.json`.
3. Set up Kaggle credentials:
   - Go to your Kaggle profile $\to$ Settings $\to$ "Create New Token" (`kaggle.json`).
   - Run Cell 2 to upload `kaggle.json` or configure Kaggle API environment variables.
4. Run all cells in `train.ipynb`.
5. Training outputs:
   - `model_web/`: The quantized TensorFlow.js graph model (`model.json` + `group1-shard*.bin`).
   - `metrics.json`: Full evaluation results on held-out test data.
   - `confusion_matrix.png`: Normalized confusion matrix visualization.
   - `MODEL_CARD.md`: Summary documentation for auditing.
6. Copy `model_web/*` to `public/models/crop-v1/` in the web repository.

---

## 6. D5 Field-Photo Gate Verification

Before deploying any model into production, the owner gate **D5** must be verified:
- Run 7–9 real uncurated farm photos collected by Swaraj Agrotech agronomists from the client through the model.
- Document predictions and accuracy in `MODEL_CARD.md`.
- Present metrics to the owner for formal approval before shipping.
