# Crop Scanner — UX Specification (v0.8.0)

**Status:** PENDING OWNER APPROVAL (Step 2 approval gate; plan `audit/SCANNER_PLAN.md` §2 / D1–D10).  
**Plan:** `audit/SCANNER_PLAN.md` (Approved 2026-11-03).  
**Design rules:** `docs/ARCHITECTURE.md` §9B — semantic tokens only (no hard-coded hex or arbitrary pixels), 8px spacing scale (`gap-2` = 8px, `gap-4` = 16px, `p-5` = 20px, `gap-6` = 24px), mobile-first (360px viewport upwards), Framer Motion exclusively via `lib/motion.ts`, and full zero-motion fallback under `prefers-reduced-motion`.

---

## 1. Principles & Design Strategy

1. **Zero Data Leakage / Total On-Device Privacy (Invariant SI-36):**
   - The user's crop photos are processed entirely inside the browser's memory using a client-side TensorFlow.js graph model (`crop-v1`).
   - Photos **never leave the device**: no Firebase Storage uploads, no base64 payloads to Firestore, and no third-party cloud API transfers.
   - If telemetry logging (D7) is enabled, only `{ classId, confidenceBp, modelVersion, createdAt }` is logged.

2. **Agronomic Safety & Transparent AI:**
   - AI predictions are aids, not absolute agronomic verdicts. Every screen prominently carries an advisory disclaimer.
   - Predictions below the superadmin confidence threshold (`minConfidenceBp`, default 70.00% / `7000` bp) or classified as `unknown` never guess; they cleanly yield an **Uncertain / Contact an Expert** state.
   - Clear distinction between **Healthy** plants (green accents, reassurance) and **Identified Issues** (amber/accent badge, actionable treatment and prevention tips).

3. **Bilingual Presentation (English + Marathi):**
   - Crop names, condition names, symptoms, and remedial advice are provided in both **English** and **मराठी (Marathi)**.
   - The user can toggle between English and Marathi seamlessly or see both in context.

4. **Field-Ready, Mobile-First Usability:**
   - Primary target is a farmer or client holding a smartphone in outdoor sunlight.
   - Minimum tap target of 44px (`min-h-11`), high-contrast card borders, large primary buttons, and direct camera integration via `<input type="file" accept="image/*" capture="environment">`.
   - Single-column linear layout on mobile (360px+), scaling gracefully to centered container on desktop.

5. **Strict Commercial Isolation:**
   - Mapped catalogue products displayed on diagnosis cards are filtered to **active products only** and show standard client selling prices (`formatSizesPrice`).
   - In accordance with SI-35 and SI-36, **no base price or cost information is ever exposed** to the client.

---

## 2. Navigation & Architecture

### 2.1 Navigation Model (`lib/workspaces.ts`)

#### Client Workspace (`CLIENT_NAV`)
- **Location:** Under the **Shop** navigation group.
- **Item Spec:**
  ```ts
  {
    href: "/scanner",
    label: "Crop Scanner",
    title: "Crop Scanner",
    group: "Shop",
    exact: true,
  }
  ```
- **Access Rule:** Any signed-in user with the `client` role (including `Admin + client`). Added to `CLIENT_PATH_PREFIXES` as `/scanner`.
- **Signed-out / unauthorized behavior:** Redirects to `/login` via existing workspace guard.

#### Superadmin Workspace (`ADMIN_NAV`)
- **Location:** Under the **Configuration** group (superadmin only).
- **Item Spec:**
  ```ts
  {
    href: "/admin/scanner",
    label: "Crop Scanner",
    title: "Crop Scanner settings",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  }
  ```
- **Access Rule:** Superadmin role only (`RoleGate`). Non-superadmins see standard 404 or redirect.

---

## 3. Client Screen: `/scanner`

### 3.1 Screen Purpose & User Flow

The `/scanner` route guides the client through a 4-step linear flow:
1. **Introduction & Scope:** Client sees the Beta badge, supported crop chips, instructions for good photos, and the advisory disclaimer.
2. **Capture / Selection:** Client taps "Take photo" or "Upload photo". Client-side verification checks file type and dimensions via `checkImageFile` / `resizeImage`.
3. **On-Device Analysis:** Asynchronous inference runs on the client. Shows progress feedback ("Loading AI model...", "Analyzing leaf texture...").
4. **Diagnosis & Action:**
   - **High Confidence (>= 7000 bp):** Issue title, crop name, confidence score, treatment advice, and matching recommended products with direct "View product" / "Add to cart".
   - **Low Confidence (< 7000 bp):** "Not sure — contact an expert" card with tips for taking a clearer leaf photo and contact options.
   - **Unknown / Non-leaf:** Friendly error indicating the photo is not recognized as one of the 14 supported crops.

---

### 3.2 Layout & Component Hierarchy (`/scanner`)

```
PageHeader (title="Crop Scanner", subtitle="Photograph a plant leaf to identify issues and get tailored remedies.")
 └ Container (max-w-2xl mx-auto px-4 py-6 space-y-6)
    ├ AdvisoryBanner (Permanent alert with legal & agronomic disclaimer)
    ├ StatusCheck: ScannerDisabledCard (Rendered if scanner config enabled === false)
    ├ Active Scanner View:
    │  ├ Card: SupportedCropsPillList (Collapsible list of the 14 supported crops with search/filter)
    │  ├ Card: CaptureArea
    │  │  ├ Drag/Drop/Tap Zone
    │  │  │  ├ Hidden <input type="file" accept="image/*" capture="environment">
    │  │  │  ├ Camera Icon (min-h-11)
    │  │  │  ├ Primary Action Button: "Take photo"
    │  │  │  └ Secondary Action: "Or choose from gallery"
    │  │  └ TipsAccordion: "Tips for accurate scan" (single leaf, clear lighting, avoid blurry background)
    │  ├ ImagePreviewArea (Visible once photo is chosen)
    │  │  ├ LeafImagePreview (aspect-square max-h-80 rounded-xl border border-border object-cover)
    │  │  ├ ActionRow
    │  │  │  ├ Button ghost: "Retake photo"
    │  │  │  └ Button primary: "Diagnose leaf" (triggers TF.js inference)
    │  ├ InferenceLoadingOverlay / Card (Visible during inference)
    │  │  ├ Spinner / Animated Pulse
    │  │  ├ StatusText: "Analyzing on your device..."
    │  │  └ SubText: "Your photo stays private on your phone"
    │  └ ResultSection (Conditional on inference outcome)
    │     ├ Case 1: Confident Diagnosis (Confidence >= 7000 bp)
    │     │  ├ Card: DiagnosisResultCard
    │     │  │  ├ Header: Badge (Healthy = success, Disease = warning) · Crop Name
    │     │  │  ├ Title: Condition Name (En) + Marathi (मराठी)
    │     │  │  ├ ConfidenceMeter: Visual bar + text ("High confidence · 89%")
    │     │  │  ├ TabGroup or DualSection: Advice & Remedies
    │     │  │  │  ├ English: Symptoms & recommended actions
    │     │  │  │  └ मराठी: लक्षणे आणि उपाययोजना
    │     │  │  └ Button outline: "Scan another leaf"
    │     │  └ Section: RecommendedProducts
    │     │     ├ Heading: "Recommended Products"
    │     │     ├ ProductsGrid (1 col on mobile, 2 col on sm:)
    │     │     │  └ ProductCard × n (catalogue price, size, Add to cart)
    │     │     └ EmptyProductsNotice (if no products mapped for condition)
    │     ├ Case 2: Low Confidence (< 7000 bp)
    │     │  ├ Card: UncertainResultCard (border-warning bg-surface)
    │     │  │  ├ Icon: AlertCircle
    │     │  │  ├ Heading: "Not sure — contact an expert"
    │     │  │  ├ Explanation: "The model detected possible {conditionHint} ({confidence}%), but confidence is below our safety threshold of 70%."
    │     │  │  ├ GuidanceList:
    │     │  │  │  • Ensure the leaf fills most of the frame
    │     │  │  │  • Avoid shadows, glare, or multiple mixed leaves
    │     │  │  │  • Confirm your crop is in the 14 supported crops list
    │     │  │  ├ ContactAgronomistButton: WhatsApp / Phone link to agronomist
    │     │  │  └ Button primary: "Try another photo"
    │     └ Case 3: Unknown / Non-crop leaf
    │        └ Card: UnknownImageCard
    │           ├ Heading: "Unrecognized leaf or object"
    │           ├ Subtext: "Our AI model only recognizes leaves from the 14 supported crops."
    │           └ Button primary: "Try again"
```

---

### 3.3 Responsive Behavior

- **Mobile Viewport (360px – 639px):**
  - Full width layout with 16px horizontal margins (`px-4`).
  - Capture button is full width (`w-full min-h-12`).
  - Image preview is centered with square aspect ratio.
  - Recommended products display as single-column stacked cards or horizontal scroll carousel.
  - Sticky bottom action bar when previewing to diagnose immediately.
- **Tablet & Desktop (640px+):**
  - Contained within `max-w-2xl` for comfortable reading and focused interaction.
  - Action buttons sit side-by-side (`flex-row gap-4`).
  - Recommended products display in a 2-column grid (`grid-cols-2 gap-4`).

---

### 3.4 Motion & Transitions (`lib/motion.ts`)

- **Page Entrance:** `pageVariants` (fade + 8px rise with `transitionBase`).
- **Result Reveal:** `fadeVariants` with `transitionBase`.
- **Product List Stagger:** `staggerContainer` with `staggerItem` for recommended product cards (delay 0.04s per card).
- **Reduced Motion:** If `prefers-reduced-motion` is active, all animated transitions collapse to instant renders via Next.js and Tailwind classes.

---

## 4. Superadmin Screen: `/admin/scanner`

### 4.1 Screen Purpose & Overview

The `/admin/scanner` screen empowers the superadmin to:
1. Manage master settings (Enable/Disable scanner, configure minimum confidence threshold in basis points).
2. Review the 38 PlantVillage condition classes + `unknown` class.
3. Edit bilingual condition names (`nameEn`, `nameMr`) and actionable advice (`adviceEn`, `adviceMr`).
4. Link active catalogue products to conditions (approved by agronomist per D9).
5. All settings modifications require explicit confirmation and write an audit record to `moneySettingsLog` (SI-25 / SI-36).

---

### 4.2 Layout & Component Hierarchy (`/admin/scanner`)

```
PageHeader (title="Crop Scanner settings", subtitle="Configure on-device AI scanner parameters and condition product mappings.")
 └ Container (max-w-6xl mx-auto px-4 py-6 space-y-8)
    ├ Card: MasterSettingsCard
    │  ├ ToggleSwitch: "Crop Scanner Enabled" (master kill-switch)
    │  ├ ConfidenceThresholdField:
    │  │  ├ Label: "Minimum confidence threshold"
    │  │  ├ Input: number input in % (e.g. 70.00%) converting to basis points (7000 bp)
    │  │  └ HelperText: "Predictions below this threshold show 'Not sure — contact an expert'."
    │  ├ ModelVersionBadge: "Active model: crop-v1 (MobileNetV2 Quantized)"
    │  └ Footer: Button primary: "Save scanner settings" (opens confirmation modal)
    │
    ├ Card: ConditionMappingSection
    │  ├ Header:
    │  │  ├ Title: "Condition & Product Mappings (39 classes)"
    │  │  ├ CropFilterSelect: Filter by any of the 14 crops or "All crops"
    │  │  └ SearchInput: Search condition name or class ID
    │  ├ ConditionsTable (responsive Table component)
    │  │  ├ Columns:
    │  │  │  ├ Crop (Badge)
    │  │  │  ├ Class ID (code font)
    │  │  │  ├ Condition Name (En / Mr)
    │  │  │  ├ Type (Healthy / Disease badge)
    │  │  │  ├ Mapped Products (count + chips)
    │  │  │  ├ Status (Active / Inactive toggle)
    │  │  │  └ Actions (Button "Edit mapping")
    │  │  └ Pagination / LoadMore
    │
    ├ Modal: EditConditionModal (Opens on "Edit mapping")
    │  ├ DialogHeader: "Edit Condition: {classId}"
    │  ├ ReadonlyInfo: Crop Name · Model Class ID · Healthy Flag
    │  ├ Fieldset: Bilingual Names
    │  │  ├ Input: "Condition Name (English)"
    │  │  └ Input: "Condition Name (मराठी)"
    │  ├ Fieldset: Bilingual Advice
    │  │  ├ Textarea: "Remedy & Advice (English)"
    │  │  └ Textarea: "Remedy & Advice (मराठी)"
    │  ├ Fieldset: Catalogue Product Association
    │  │  ├ MultiProductPicker:
    │  │  │  ├ Search catalogue input
    │  │  │  ├ Selected product chips (with remove × button)
    │  │  │  └ Product list selection (displays photo, title, category, selling price; NEVER base price)
    │  │  └ AgronomistApprovalNotice: "Ensure product treatments comply with agronomist guidelines."
    │  ├ ToggleSwitch: "Condition active in scanner"
    │  └ DialogFooter:
    │     ├ Button ghost: "Cancel"
    │     └ Button primary: "Save condition"
    │
    └ Modal: ConfirmSettingsChangeModal
       ├ Title: "Confirm Scanner Settings Change"
       ├ SummaryDiff: Old threshold vs New threshold, Enabled status diff
       ├ Notice: "This change will be recorded in the system audit log."
       └ DialogFooter:
          ├ Button ghost: "Cancel"
          └ Button primary: "Confirm & Save"
```

---

## 5. Copy & Localization Table

All client-facing strings are strictly defined to avoid confusion, panic, or ungrounded claims.

| Key / Context | English (En) | Marathi (मराठी) |
|---|---|---|
| **Page Title** | Crop Scanner | पीक रोग स्कॅनर |
| **Page Subtitle** | Photograph a crop leaf to identify health issues and get remedies. | पिकाच्या पानाचा फोटो काढून रोग ओळखा आणि योग्य उपाय मिळवा. |
| **Permanent Disclaimer** | **Advisory only:** This AI scanner is a preliminary diagnostic aid. Always verify with an agronomist before applying major chemical treatments. | **केवळ मार्गदर्शनासाठी:** हा AI स्कॅनर प्राथमिक मार्गदर्शनासाठी आहे. कोणतीही रासायनिक फवारणी करण्यापूर्वी कृषी तज्ञांचा सल्ला अवश्य घ्या. |
| **Capture: Take Photo** | Take leaf photo | पाPixelचा फोटो घ्या |
| **Capture: Gallery** | Choose from gallery | गॅलरीतून निवडा |
| **Capture Tips: Title** | Tips for an accurate diagnosis | अचूक निदानासाठी महत्त्वाच्या टिप्स |
| **Capture Tip 1** | Focus closely on a single infected or healthy leaf. | एका वेळी एकाच पानावर कॅमेरा केंद्रित करा. |
| **Capture Tip 2** | Ensure natural daylight without deep shadows or glare. | चांगल्या सूर्यप्रकाशात फोटो घ्या, सावली किंवा चमक टाळा. |
| **Capture Tip 3** | Avoid capturing soil, weeds, or multiple overlapping leaves. | आजूबाजूची माती, गवत किंवा इतर पाने फोटोत येणार नाहीत याची काळजी घ्या. |
| **Supported Crops Title** | Supported crops (Beta) | सहाय्यक पिके (बीटा आवृत्ती) |
| **Supported Crops Notice** | Currently supports 14 crops: Apple, Blueberry, Cherry, Corn, Grape, Orange, Peach, Bell Pepper, Potato, Raspberry, Soybean, Squash, Strawberry, and Tomato. | सध्या १४ पिकांसाठी उपलब्ध: सफरचंद, ब्लूबेरी, चेरी, मका, द्राक्षे, संत्री, पीच, शिमला मिरची, बटाटा, रास्पबेरी, सोयाबीन, भोपळा, स्ट्रॉबेरी आणि टोमॅटो. |
| **Analyzing: Header** | Analyzing leaf on device... | आपल्या मोबाईलवर फोटो तपासत आहे... |
| **Analyzing: Privacy Note** | Complete privacy: your photo never leaves your phone. | संपूर्ण गोपनीयता: तुमचा फोटो तुमच्या फोनबाहेर जात नाही. |
| **Result: Healthy** | Healthy plant | निरोगी पीक |
| **Result: Issue Detected** | Issue detected | पानावर रोग आढळला |
| **Confidence: High** | High confidence ({pct}%) | उच्च खात्री ({pct}%) |
| **Confidence: Moderate** | Likely match ({pct}%) | संभाव्य निदान ({pct}%) |
| **Uncertain: Title** | Not sure — contact an expert | खात्रीशीर निदान नाही — तज्ञांशी संपर्क साधा |
| **Uncertain: Description** | The AI detected symptoms possibly matching **{hint}** ({pct}%), but the confidence is below our safety standard of 70%. Please consult an agronomist. | AI ला हे **{hint}** ({pct}%) असण्याची शक्यता वाटते, परंतु आमची खात्री ७०% पेक्षा कमी आहे. कृपया कृषी तज्ञांचा सल्ला घ्या. |
| **Unknown: Title** | Unrecognized leaf or image | अनोळखी पान किंवा फोटो |
| **Unknown: Description** | We could not identify this leaf as one of our 14 supported crops. Please verify the crop type and try a clearer leaf photo. | हा फोटो आमच्या १४ सहाय्यक पिकांपैकी वाटत नाही. कृपया पीक तपासा आणि स्पष्ट फोटो पुन्हा काढा. |
| **Action: Scan Another** | Scan another leaf | दुसरे पान स्कॅन करा |
| **Action: Try Again** | Try another photo | पुन्हा प्रयत्न करा |
| **Action: View Product** | View product | उत्पादन पहा |
| **Action: Add to Cart** | Add to cart | कार्टमध्ये जोडा |
| **Action: Agronomist Helpline** | Contact Swaraj Agronomist | स्वराज कृषी सहाय्यकांशी बोला |
| **Error: File Too Large** | Image must be under 10 MB. | फोटो १० MB पेक्षा कमी असावा. |
| **Error: Invalid Format** | Please upload a JPG, PNG, or WebP photo. | कृपया JPG, PNG किंवा WebP स्वरूपात फोटो निवडा. |
| **Error: HEIC Detected** | Live iPhone HEIC photos are not directly supported. Please select a JPG or take a standard photo. | आयफोन HEIC फोटो चालत नाही. कृपया JPG फोटो निवडा किंवा कॅमेऱ्याने थेट फोटो घ्या. |
| **Scanner Disabled Title** | Crop Scanner is currently offline | पीक स्कॅनर सध्या बंद आहे |
| **Scanner Disabled Body** | Our diagnostic service is undergoing scheduled maintenance. Please check back shortly or contact support. | आमची स्कॅनर सेवा सध्या देखभालीसाठी बंद आहे. कृपया थोड्या वेळाने प्रयत्न करा. |

---

## 6. Accessibility & Interaction States Matrix

### 6.1 Accessibility Standards
- **Keyboard Navigation:** Full focus trap on modals (`Modal`), logical tab stops through `<input type="file">`, buttons, and product links.
- **Screen Readers:**
  - Dynamic result updates announced via `aria-live="polite"`.
  - Error messages announce via `role="alert"`.
  - Image preview carries descriptive `alt="Selected crop leaf for diagnosis"`.
- **Target Sizes:** All interactive elements (`Button`, file picker trigger, tabs) measure `>= 44px` in height.
- **Contrast Ratios:** Text tokens (`text`, `text-secondary`, `primary`, `danger`, `warning`) comply with WCAG AA (>= 4.5:1 against `background` / `surface`).

### 6.2 Interaction States

| Component | Default | Hover | Active | Focus-Visible | Disabled | Loading |
|---|---|---|---|---|---|---|
| **Capture Button** | `bg-primary text-primary-foreground` | `opacity-90` | `scale-[0.99]` | `ring-2 ring-primary ring-offset-2` | `opacity-50 cursor-not-allowed` | `Spinner` + "Processing..." |
| **Retake Button** | `border border-border text-text` | `bg-surface-hover` | `scale-[0.99]` | `ring-2 ring-primary ring-offset-2` | `opacity-50` | — |
| **Product Card** | `bg-surface border border-border rounded-xl` | `-translate-y-1 border-text-muted shadow-sm` | `scale-[0.99]` | `ring-2 ring-primary` | — | `Skeleton` card |
| **Confidence Bar** | `bg-surface-muted h-2.5 rounded-full` | — | — | — | — | Shimmer wave |
| **Admin Threshold Input** | `border-border bg-surface` | `border-text-muted` | `border-primary` | `ring-2 ring-primary` | `bg-surface-muted cursor-not-allowed` | — |

---

## 7. Approval Gate & Next Step

This specification details the user experience, component hierarchy, copy, and accessibility rules for `/scanner` and `/admin/scanner`.

Upon owner approval of this specification, implementation will proceed to **SC1 (Training pipeline outside the app: `ml/crop-scanner/`)**.
