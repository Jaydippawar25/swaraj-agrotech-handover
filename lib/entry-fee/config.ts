/**
 * Entry fee and onboarding amount configuration for Swaraj Agrotech.
 *
 * Configurable solely by Superadmin.
 * Enforces separate entry amounts for Client invites and Admin + Client invites.
 */

export interface EntryFeeConfig {
  clientAmountPaise: number;
  adminAmountPaise: number;
  enabled: boolean;
  welcomeNote?: string;
  perks?: string[];
}

export const DEFAULT_ENTRY_FEE_PERKS = [
  "Verified member ID & personal invite referral link",
  "Access to wholesale agro-products & member discounts",
  "Multi-level direct & team commission earnings",
  "Eligibility for rank promotions, gifts, and cash bonuses",
];

export const DEFAULT_ENTRY_FEE_CONFIG: EntryFeeConfig = {
  clientAmountPaise: 50000,   // ₹500
  adminAmountPaise: 100000,   // ₹1,000
  enabled: true,
  welcomeNote: "One-time membership entry fee to join the Swaraj Agrotech organization.",
  perks: DEFAULT_ENTRY_FEE_PERKS,
};

export interface EntryFeeInput {
  clientAmountRupees: number;
  adminAmountRupees: number;
  enabled?: boolean;
  welcomeNote?: string;
  perks?: string[];
}

export interface ValidationResult {
  ok: boolean;
  errors?: Record<string, string>;
  value?: EntryFeeConfig;
}

export function validateEntryFeeInput(input: unknown): ValidationResult {
  if (!input || typeof input !== "object") {
    return { ok: false, errors: { _general: "Invalid configuration input." } };
  }

  const data = input as Partial<EntryFeeInput>;
  const errors: Record<string, string> = {};

  // Client Amount
  const clientRs = data.clientAmountRupees;
  if (typeof clientRs !== "number" || !Number.isInteger(clientRs) || clientRs < 0) {
    errors.clientAmountRupees = "Client entry amount must be a whole number of rupees (0 or more).";
  } else if (clientRs > 1000000) {
    errors.clientAmountRupees = "Client entry amount cannot exceed ₹10,00,000.";
  }

  // Admin + Client Amount
  const adminRs = data.adminAmountRupees;
  if (typeof adminRs !== "number" || !Number.isInteger(adminRs) || adminRs < 0) {
    errors.adminAmountRupees = "Admin + client entry amount must be a whole number of rupees (0 or more).";
  } else if (adminRs > 1000000) {
    errors.adminAmountRupees = "Admin + client entry amount cannot exceed ₹10,00,000.";
  }

  const enabled = typeof data.enabled === "boolean" ? data.enabled : true;
  const welcomeNote = typeof data.welcomeNote === "string" ? data.welcomeNote.trim().slice(0, 300) : DEFAULT_ENTRY_FEE_CONFIG.welcomeNote;
  
  const perks = Array.isArray(data.perks)
    ? data.perks.map((p) => String(p).trim()).filter((p) => p.length > 0).slice(0, 8)
    : DEFAULT_ENTRY_FEE_CONFIG.perks;

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      clientAmountPaise: (clientRs as number) * 100,
      adminAmountPaise: (adminRs as number) * 100,
      enabled,
      welcomeNote,
      perks,
    },
  };
}

/**
 * Returns the entry amount in paise and rupees for an invite role ("client" or "admin").
 */
export function resolveEntryAmount(
  config: Partial<EntryFeeConfig> | null | undefined,
  role?: "client" | "admin" | null
): { paise: number; rupees: number; enabled: boolean } {
  const current = { ...DEFAULT_ENTRY_FEE_CONFIG, ...(config || {}) };
  const isEnabled = current.enabled !== false;
  const isClient = role !== "admin";

  const paise = isEnabled
    ? isClient
      ? (typeof current.clientAmountPaise === "number" ? current.clientAmountPaise : DEFAULT_ENTRY_FEE_CONFIG.clientAmountPaise)
      : (typeof current.adminAmountPaise === "number" ? current.adminAmountPaise : DEFAULT_ENTRY_FEE_CONFIG.adminAmountPaise)
    : 0;

  return {
    paise,
    rupees: Math.floor(paise / 100),
    enabled: isEnabled && paise > 0,
  };
}

export function formatIndianRupees(rupees: number): string {
  return `₹${rupees.toLocaleString("en-IN")}`;
}
