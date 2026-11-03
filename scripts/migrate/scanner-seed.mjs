/**
 * Crop Scanner Initial Seed Script (SC3, v0.8.0).
 *
 * Requirements:
 * - DRY RUN by default: prints plan and writes nothing unless `--apply`.
 * - Environment boundary: emulator or dev project only (via prices-to-paise.mjs).
 * - Idempotent: creates or updates `scannerConditions/{classId}` docs for all 39 classes.
 * - Leaves productIds empty `[]` (to be approved by agronomist per D9).
 * - Seeds default bilingual names and advice for all 38 PlantVillage foliar conditions + unknown class.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { DEV_PROJECT, GuardError, openDb, resolveTarget } from "./prices-to-paise.mjs";
import { parseArgs } from "./m64-roles.mjs";

export { GuardError, openDb, parseArgs, resolveTarget };

export const BY_UID = "migration:scanner-seed";

export const CROP_NAMES_MR = {
  apple: "सफरचंद",
  blueberry: "ब्लूबेरी",
  cherry: "चेरी",
  corn: "मका",
  grape: "द्राक्षे",
  orange: "संत्री",
  peach: "पीच",
  bell_pepper: "शिमला मिरची",
  potato: "बटाटा",
  raspberry: "रास्पबेरी",
  soybean: "सोयाबीन",
  squash: "भोपळा",
  strawberry: "स्ट्रॉबेरी",
  tomato: "टोमॅटो",
  unknown: "अनोळखी",
};

/**
 * Extracts crop prefix from classId (e.g. "tomato_early_blight" -> "tomato", "bell_pepper_healthy" -> "bell_pepper").
 */
export function extractCrop(classId) {
  if (classId.startsWith("bell_pepper_")) return "bell_pepper";
  if (classId === "unknown") return "unknown";
  const firstUnderscore = classId.indexOf("_");
  return firstUnderscore === -1 ? classId : classId.slice(0, firstUnderscore);
}

/**
 * Formats a classId into a readable title (e.g. "tomato_early_blight" -> "Tomato Early Blight").
 */
export function formatClassTitle(classId) {
  return classId
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Generates default seed payload for a condition.
 */
export function defaultConditionPayload(classId) {
  const crop = extractCrop(classId);
  const isHealthy = classId.endsWith("_healthy");
  const cropMr = CROP_NAMES_MR[crop] || crop;
  const titleEn = formatClassTitle(classId);

  let nameMr = isHealthy ? `निरोगी ${cropMr}` : `${cropMr} रोग (${titleEn})`;
  let adviceEn = isHealthy
    ? "Your crop foliage appears healthy and vigorous. Maintain regular irrigation and balanced nutrient management."
    : `Symptoms indicative of ${titleEn} were detected. Isolate affected leaves, avoid excess overhead moisture, and consult your agronomist before spraying.`;
  let adviceMr = isHealthy
    ? "तुमच्या पिकाची पाने निरोगी आणि जोमदार दिसत आहेत. नियमित पाणी व्यवस्थापन आणि संतुलित खते चालू ठेवा."
    : `पानांवर ${nameMr} ची लक्षणे आढळली आहेत. बाधित पाने काढून टाका, अतिरिक्त ओलावा टाळा आणि तज्ञांच्या सल्ल्याने योग्य फवारणी करा.`;

  if (classId === "unknown") {
    nameMr = "अनोळखी पान किंवा वस्तू";
    adviceEn = "Could not identify as one of the 14 supported crops. Please capture a clear, well-lit photo of a single leaf.";
    adviceMr = "१४ सहाय्यक पिकांपैकी पान ओळखता आले नाही. कृपया चांगल्या प्रकाशात एकाच पानाचा स्पष्ट फोटो काढा.";
  }

  return {
    classId,
    crop,
    nameEn: titleEn,
    nameMr,
    adviceEn,
    adviceMr,
    productIds: [],
    isHealthy,
    active: classId !== "unknown",
  };
}

export const USAGE = `
Usage: node scripts/migrate/scanner-seed.mjs [options]
       npm run seed:scanner -- [options]

Seeds the 39 scannerConditions/{classId} documents from labels.json.
Leaves productIds empty [] for superadmin / agronomist mapping.
DRY RUN by default: prints the plan and writes nothing.

Options:
  --apply              Write to database. Without it, nothing is written.
  --project <id>       The project. On the emulator it defaults to GOOGLE_CLOUD_PROJECT.
  --i-understand-dev   Required, together with --project ${DEV_PROJECT}, to target dev.
  -h, --help           Show this text.
`;

export async function run(args = process.argv.slice(2)) {
  const parsed = parseArgs(args);
  if (parsed.help) {
    console.log(USAGE);
    return { exitCode: 0 };
  }

  const target = resolveTarget(parsed);
  console.log(`Target: ${target.kind} (${target.projectId})`);
  console.log(`Mode:   ${parsed.apply ? "APPLY (writes enabled)" : "DRY RUN (no writes)"}`);

  const db = openDb(target);

  // Load labels.json
  const labelsPath = path.join(process.cwd(), "public", "models", "crop-v1", "labels.json");
  if (!fs.existsSync(labelsPath)) {
    throw new Error(`labels.json not found at ${labelsPath}`);
  }
  const { classes } = JSON.parse(fs.readFileSync(labelsPath, "utf-8"));
  console.log(`Found ${classes.length} classes to seed in scannerConditions.`);

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const classId of classes) {
    const ref = db.collection("scannerConditions").doc(classId);
    const snap = await ref.get();
    const defaults = defaultConditionPayload(classId);

    if (!snap.exists) {
      console.log(`[CREATE] ${classId} (${defaults.crop}) -> ${defaults.nameEn}`);
      if (parsed.apply) {
        await ref.set({
          ...defaults,
          updatedAt: new Date().toISOString(),
          updatedBy: BY_UID,
        });
      }
      created++;
    } else {
      const data = snap.data();
      // Keep existing productIds and custom advice
      const updates = {};
      if (!data.nameEn) updates.nameEn = defaults.nameEn;
      if (!data.nameMr) updates.nameMr = defaults.nameMr;
      if (!data.adviceEn) updates.adviceEn = defaults.adviceEn;
      if (!data.adviceMr) updates.adviceMr = defaults.adviceMr;
      if (typeof data.active !== "boolean") updates.active = defaults.active;
      if (typeof data.isHealthy !== "boolean") updates.isHealthy = defaults.isHealthy;
      if (!Array.isArray(data.productIds)) updates.productIds = [];

      if (Object.keys(updates).length > 0) {
        console.log(`[UPDATE] ${classId}: filling ${Object.keys(updates).join(", ")}`);
        if (parsed.apply) {
          await ref.update({
            ...updates,
            updatedAt: new Date().toISOString(),
            updatedBy: BY_UID,
          });
        }
        updated++;
      } else {
        skipped++;
      }
    }
  }

  console.log(`\nSummary: ${created} to create, ${updated} to update, ${skipped} unchanged.`);
  if (!parsed.apply) {
    console.log("DRY RUN completed. Run with --apply to commit changes.");
  }

  return { exitCode: 0, created, updated, skipped };
}

const isEntry = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isEntry) {
  run().then(
    ({ exitCode }) => process.exit(exitCode),
    (err) => {
      console.error(err instanceof GuardError ? err.message : err);
      process.exit(err instanceof GuardError ? err.exitCode : 1);
    }
  );
}
