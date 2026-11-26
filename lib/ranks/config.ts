/**
 * M6.3 A5 — rank steps: validation, ordering and the rank maths. Pure: no
 * Firebase, no React, so the routes, the refresh job, the pages and the tests
 * share one copy.
 *
 * A step is `{ id, name, minMembers, reward }`, where `reward` is money into
 * the wallet (`{ type: "wallet", amountPaise }`, whole rupees) or a gift
 * handed over offline (`{ type: "gift", description }`). At most 20 steps;
 * thresholds unique; stored sorted by `minMembers`. An empty list switches
 * ranks off (team counts still count).
 */

export const MAX_STEPS = 20;
export const NAME_MAX = 40;
export const GIFT_MAX = 200;

export type RankReward = { type: "wallet"; amountPaise: number } | { type: "gift"; description: string };

export interface RankStep {
  id: string;
  name: string;
  minMembers: number;
  minSalesPaise?: number; // Whole rupee paise (e.g. 10000000 = ₹1,00,000 / 1 Lakh)
  minChains?: number;     // Number of completed 5-member chains required
  reward: RankReward;
}

export interface MemberRankStats {
  activeMembers: number;
  chainSalesPaise?: number;
  completedChainsCount?: number;
}

/** Per-field errors, keyed by the step's position in the input and the field (UX §7 copy). */
export type StepFieldErrors = Record<string, string>;

export type ValidateStepsResult =
  | { ok: true; steps: RankStep[] }
  | { ok: false; error: string; fieldErrors: StepFieldErrors };

/** UX §7 — the steps editor's error copy. */
export const STEP_ERRORS = {
  name: "Add a name.",
  nameLong: `Shorten this to ${NAME_MAX} characters.`,
  members: "Enter a whole number of members, 1 or more.",
  membersDuplicate: (n: number) => `Another step already uses ${n} members.`,
  rewardType: "Choose Money or Gift.",
  amount: "Enter an amount above ₹0.",
  amountWhole: "Enter whole rupees, no paise.",
  gift: "Describe the gift.",
  giftLong: `Shorten this to ${GIFT_MAX} characters.`,
  id: "This step is not one of the saved steps. Reload the page and try again.",
  tooMany: `At most ${MAX_STEPS} steps.`,
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Validates the editor's input.
 *
 * - `existingIds`: the ids of the stored steps. A step may keep one of them (an
 *   edit); a step without an id is new and gets `newId()`. An unknown id is
 *   refused, so a removed step's id can never come back attached to different
 *   values (its unlocks still exist).
 * - The result is sorted by `minMembers`.
 */
export function validateSteps(
  input: unknown,
  { existingIds = [], newId }: { existingIds?: readonly string[]; newId: () => string }
): ValidateStepsResult {
  const fieldErrors: StepFieldErrors = {};
  if (!Array.isArray(input)) {
    return { ok: false, error: "Send the steps as a list.", fieldErrors };
  }
  if (input.length > MAX_STEPS) {
    return { ok: false, error: STEP_ERRORS.tooMany, fieldErrors };
  }

  const known = new Set(existingIds);
  const seenIds = new Set<string>();
  const seenThresholds = new Map<number, number>();
  const steps: RankStep[] = [];

  input.forEach((raw, i) => {
    const step = isRecord(raw) ? raw : {};
    const err = (field: string, message: string) => {
      fieldErrors[`${i}.${field}`] = message;
    };

    let id: string;
    if (step.id === undefined || step.id === null || step.id === "") {
      id = newId();
    } else if (typeof step.id === "string" && known.has(step.id) && !seenIds.has(step.id)) {
      id = step.id;
    } else {
      err("id", STEP_ERRORS.id);
      id = "";
    }
    seenIds.add(id);

    const name = typeof step.name === "string" ? step.name.trim() : "";
    if (name.length === 0) err("name", STEP_ERRORS.name);
    else if (name.length > NAME_MAX) err("name", STEP_ERRORS.nameLong);

    const minMembers = step.minMembers;
    if (typeof minMembers !== "number" || !Number.isSafeInteger(minMembers) || minMembers < 1) {
      err("minMembers", STEP_ERRORS.members);
    } else if (seenThresholds.has(minMembers) && step.minSalesPaise === undefined && step.minChains === undefined) {
      err("minMembers", STEP_ERRORS.membersDuplicate(minMembers));
    } else {
      seenThresholds.set(minMembers, i);
    }

    // Optional minSalesPaise (e.g. 10000000 = ₹1 Lakh sale)
    let minSalesPaise: number | undefined = undefined;
    if (step.minSalesPaise !== undefined && step.minSalesPaise !== null && step.minSalesPaise !== "") {
      const sales = typeof step.minSalesPaise === "string" ? Number(step.minSalesPaise) : step.minSalesPaise;
      if (typeof sales !== "number" || !Number.isSafeInteger(sales) || sales < 0) {
        err("minSalesPaise", "Enter a whole rupee sales amount, 0 or more.");
      } else if (sales % 100 !== 0) {
        err("minSalesPaise", "Enter whole rupees for sales, no paise.");
      } else if (sales > 0) {
        minSalesPaise = sales;
      }
    }

    // Optional minChains (e.g. 5 completed chains)
    let minChains: number | undefined = undefined;
    if (step.minChains !== undefined && step.minChains !== null && step.minChains !== "") {
      const chains = typeof step.minChains === "string" ? Number(step.minChains) : step.minChains;
      if (typeof chains !== "number" || !Number.isSafeInteger(chains) || chains < 0) {
        err("minChains", "Enter a whole number of completed chains, 0 or more.");
      } else if (chains > 0) {
        minChains = chains;
      }
    }

    const r = isRecord(step.reward) ? step.reward : {};
    let reward: RankReward | null = null;
    if (r.type === "wallet") {
      const amountPaise = r.amountPaise;
      if (typeof amountPaise !== "number" || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
        err("reward.amountPaise", STEP_ERRORS.amount);
      } else if (amountPaise % 100 !== 0) {
        err("reward.amountPaise", STEP_ERRORS.amountWhole);
      } else {
        reward = { type: "wallet", amountPaise };
      }
    } else if (r.type === "gift") {
      const description = typeof r.description === "string" ? r.description.trim() : "";
      if (description.length === 0) err("reward.description", STEP_ERRORS.gift);
      else if (description.length > GIFT_MAX) err("reward.description", STEP_ERRORS.giftLong);
      else reward = { type: "gift", description };
    } else {
      err("reward.type", STEP_ERRORS.rewardType);
    }

    if (reward && id && typeof minMembers === "number") {
      steps.push({
        id,
        name,
        minMembers,
        ...(minSalesPaise !== undefined ? { minSalesPaise } : {}),
        ...(minChains !== undefined ? { minChains } : {}),
        reward,
      });
    }
  });

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: "Some steps have errors.", fieldErrors };
  }
  return { ok: true, steps: sortSteps(steps) };
}

/** Sorted by `minMembers` ascending, then `minSalesPaise`, then `minChains`. */
export function sortSteps<S extends { minMembers: number; minSalesPaise?: number; minChains?: number }>(steps: readonly S[]): S[] {
  return [...steps].sort((a, b) => {
    if (a.minMembers !== b.minMembers) return a.minMembers - b.minMembers;
    if ((a.minSalesPaise ?? 0) !== (b.minSalesPaise ?? 0)) return (a.minSalesPaise ?? 0) - (b.minSalesPaise ?? 0);
    return (a.minChains ?? 0) - (b.minChains ?? 0);
  });
}

/**
 * Checks whether a member has achieved a rank step.
 * Enforces the AND condition:
 *   - Active members >= minMembers
 *   - AND Chain sales >= minSalesPaise (if configured)
 *   - AND Completed chains >= minChains (if configured)
 */
export function isStepReached<S extends { minMembers: number; minSalesPaise?: number; minChains?: number }>(
  step: S,
  statsOrMembers: number | MemberRankStats,
  chainSalesPaise?: number,
  completedChainsCount?: number
): boolean {
  const activeMembers = typeof statsOrMembers === "number" ? statsOrMembers : statsOrMembers.activeMembers;
  const sales = typeof statsOrMembers === "number" ? (chainSalesPaise ?? 0) : (statsOrMembers.chainSalesPaise ?? chainSalesPaise ?? 0);
  const chains = typeof statsOrMembers === "number" ? (completedChainsCount ?? 0) : (statsOrMembers.completedChainsCount ?? completedChainsCount ?? 0);

  if (activeMembers < step.minMembers) return false;
  if (step.minSalesPaise && step.minSalesPaise > 0 && sales < step.minSalesPaise) return false;
  if (step.minChains && step.minChains > 0 && chains < step.minChains) return false;

  return true;
}

/** The highest step reached: active members, sales, and chains all satisfy the step's criteria. */
export function rankFor<S extends { minMembers: number; minSalesPaise?: number; minChains?: number }>(
  statsOrMembers: number | MemberRankStats,
  steps: readonly S[],
  chainSalesPaise?: number,
  completedChainsCount?: number
): S | null {
  let reached: S | null = null;
  for (const step of sortSteps(steps)) {
    if (isStepReached(step, statsOrMembers, chainSalesPaise, completedChainsCount)) {
      reached = step;
    }
  }
  return reached;
}

/** The first step not yet reached, or null at the top (or with no steps). */
export function nextStep<S extends { minMembers: number; minSalesPaise?: number; minChains?: number }>(
  statsOrMembers: number | MemberRankStats,
  steps: readonly S[],
  chainSalesPaise?: number,
  completedChainsCount?: number
): S | null {
  return sortSteps(steps).find((s) => !isStepReached(s, statsOrMembers, chainSalesPaise, completedChainsCount)) ?? null;
}

/** One changed field of a step. */
export interface StepFieldChange {
  field: "name" | "minMembers" | "minSalesPaise" | "minChains" | "reward";
  before: unknown;
  after: unknown;
}

export interface StepChanges {
  added: RankStep[];
  removed: RankStep[];
  changed: Array<{ id: string; before: RankStep; after: RankStep; fields: StepFieldChange[] }>;
}

const sameReward = (a: RankReward, b: RankReward) =>
  a.type === b.type &&
  (a.type === "wallet"
    ? a.amountPaise === (b as { amountPaise: number }).amountPaise
    : a.description === (b as { description: string }).description);

/**
 * Added, removed and changed steps (matched by id), field by field. For the
 * save-confirmation dialog and the change history (UX §2.3.3).
 */
export function describeStepChanges(before: readonly RankStep[], after: readonly RankStep[]): StepChanges {
  const old = new Map(before.map((s) => [s.id, s]));
  const next = new Map(after.map((s) => [s.id, s]));
  const added = sortSteps(after.filter((s) => !old.has(s.id)));
  const removed = sortSteps(before.filter((s) => !next.has(s.id)));
  const changed: StepChanges["changed"] = [];
  for (const s of sortSteps(after)) {
    const prev = old.get(s.id);
    if (!prev) continue;
    const fields: StepFieldChange[] = [];
    if (prev.name !== s.name) fields.push({ field: "name", before: prev.name, after: s.name });
    if (prev.minMembers !== s.minMembers) fields.push({ field: "minMembers", before: prev.minMembers, after: s.minMembers });
    if ((prev.minSalesPaise ?? 0) !== (s.minSalesPaise ?? 0)) {
      fields.push({ field: "minSalesPaise", before: prev.minSalesPaise ?? 0, after: s.minSalesPaise ?? 0 });
    }
    if ((prev.minChains ?? 0) !== (s.minChains ?? 0)) {
      fields.push({ field: "minChains", before: prev.minChains ?? 0, after: s.minChains ?? 0 });
    }
    if (!sameReward(prev.reward, s.reward)) fields.push({ field: "reward", before: prev.reward, after: s.reward });
    if (fields.length > 0) changed.push({ id: s.id, before: prev, after: s, fields });
  }
  return { added, removed, changed };
}

/**
 * The steps that can unlock for members who were not eligible before this
 * change: every added step, and every step whose threshold went down.
 */
export function newlyReachableSteps(changes: StepChanges): RankStep[] {
  return [
    ...changes.added,
    ...changes.changed
      .filter((c) => {
        const membersDown = c.after.minMembers < c.before.minMembers;
        const salesDown = (c.after.minSalesPaise ?? 0) < (c.before.minSalesPaise ?? 0);
        const chainsDown = (c.after.minChains ?? 0) < (c.before.minChains ?? 0);
        return membersDown || salesDown || chainsDown;
      })
      .map((c) => c.after),
  ];
}

/** Reads stored steps defensively: anything malformed is dropped, the rest sorted. */
export function storedSteps(data: unknown): RankStep[] {
  const raw = isRecord(data) && Array.isArray(data.steps) ? data.steps : [];
  const steps: RankStep[] = [];
  for (const s of raw) {
    if (!isRecord(s) || typeof s.id !== "string" || typeof s.name !== "string") continue;
    if (typeof s.minMembers !== "number" || !Number.isSafeInteger(s.minMembers) || s.minMembers < 1) continue;
    const minSalesPaise =
      typeof s.minSalesPaise === "number" && Number.isSafeInteger(s.minSalesPaise) && s.minSalesPaise > 0
        ? s.minSalesPaise
        : undefined;
    const minChains =
      typeof s.minChains === "number" && Number.isSafeInteger(s.minChains) && s.minChains > 0
        ? s.minChains
        : undefined;
    const r = isRecord(s.reward) ? s.reward : null;
    if (r?.type === "wallet" && typeof r.amountPaise === "number" && Number.isSafeInteger(r.amountPaise) && r.amountPaise > 0) {
      steps.push({
        id: s.id,
        name: s.name,
        minMembers: s.minMembers,
        ...(minSalesPaise !== undefined ? { minSalesPaise } : {}),
        ...(minChains !== undefined ? { minChains } : {}),
        reward: { type: "wallet", amountPaise: r.amountPaise },
      });
    } else if (r?.type === "gift" && typeof r.description === "string" && r.description.length > 0) {
      steps.push({
        id: s.id,
        name: s.name,
        minMembers: s.minMembers,
        ...(minSalesPaise !== undefined ? { minSalesPaise } : {}),
        ...(minChains !== undefined ? { minChains } : {}),
        reward: { type: "gift", description: r.description },
      });
    }
  }
  return sortSteps(steps);
}
