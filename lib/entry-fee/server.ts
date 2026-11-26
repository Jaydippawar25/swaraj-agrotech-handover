import { db } from "@/lib/firebase-admin";
import { DEFAULT_ENTRY_FEE_CONFIG, type EntryFeeConfig } from "./config";

export async function readEntryFeeConfig(): Promise<EntryFeeConfig> {
  try {
    const snap = await db.collection("settings").doc("entryFee").get();
    if (!snap.exists) {
      return DEFAULT_ENTRY_FEE_CONFIG;
    }
    const data = snap.data();
    return {
      clientAmountPaise:
        typeof data?.clientAmountPaise === "number" ? data.clientAmountPaise : DEFAULT_ENTRY_FEE_CONFIG.clientAmountPaise,
      adminAmountPaise:
        typeof data?.adminAmountPaise === "number" ? data.adminAmountPaise : DEFAULT_ENTRY_FEE_CONFIG.adminAmountPaise,
      enabled: typeof data?.enabled === "boolean" ? data.enabled : DEFAULT_ENTRY_FEE_CONFIG.enabled,
      welcomeNote: typeof data?.welcomeNote === "string" ? data.welcomeNote : DEFAULT_ENTRY_FEE_CONFIG.welcomeNote,
      perks: Array.isArray(data?.perks) ? data.perks : DEFAULT_ENTRY_FEE_CONFIG.perks,
    };
  } catch (err) {
    console.error("Failed to read entryFee config:", err);
    return DEFAULT_ENTRY_FEE_CONFIG;
  }
}
