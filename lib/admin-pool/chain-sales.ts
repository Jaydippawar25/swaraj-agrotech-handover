/**
 * M6.4 E4 — chain sales (decision 3, SI-31): a member's own value plus the
 * value of everyone below them at every depth, by the sponsor tree as it is
 * now. Pure; the `countTeams` walk of `lib/ranks/refresh-server.ts`,
 * generalised: iterative, cycle-safe, exact.
 *
 * - `sponsors`: uid → sponsorId. A sponsor that isn't in the map (or null)
 *   makes the member a root.
 * - `own`: uid → that member's own value (their year's delivered sales). A
 *   value for an id that isn't a user is still counted for that id, as a root.
 * - Overlapping chains are counted in each: a sale counts for the seller and
 *   for every sponsor above them.
 * - A sponsor cycle throws `ChainSalesError("SPONSOR_CYCLE")`, naming a member.
 */

export class ChainSalesError extends Error {
  constructor(readonly code: "SPONSOR_CYCLE" | "TOO_LARGE", message: string) {
    super(message);
    this.name = "ChainSalesError";
  }
}

export function sumSubtrees(
  sponsors: ReadonlyMap<string, string | null>,
  own: ReadonlyMap<string, number>
): Map<string, number> {
  const nodes = new Set<string>([...sponsors.keys(), ...own.keys()]);
  const parentOf = (uid: string): string | null => {
    const p = sponsors.get(uid) ?? null;
    return p !== null && sponsors.has(p) ? p : null;
  };

  // Depth from each member's root, following sponsors; a walk that meets a
  // member already on it is a cycle.
  const depth = new Map<string, number>();
  for (const start of nodes) {
    if (depth.has(start)) continue;
    const path: string[] = [];
    const onPath = new Set<string>();
    let cur: string | null = start;
    while (cur !== null && !depth.has(cur)) {
      if (onPath.has(cur)) {
        throw new ChainSalesError("SPONSOR_CYCLE", `The sponsor chain loops back on itself at user ${cur}.`);
      }
      onPath.add(cur);
      path.push(cur);
      cur = parentOf(cur);
    }
    let d = cur === null ? -1 : (depth.get(cur) ?? -1);
    for (let i = path.length - 1; i >= 0; i--) {
      d += 1;
      depth.set(path[i], d);
    }
  }

  // Deepest first: each member passes its total (own + below) to its sponsor.
  const totals = new Map<string, number>();
  for (const uid of nodes) {
    const v = own.get(uid) ?? 0;
    if (!Number.isSafeInteger(v) || v < 0) throw new ChainSalesError("TOO_LARGE", `Sales for ${uid} aren't a whole number of paise.`);
    totals.set(uid, v);
  }
  const order = [...nodes].sort((a, b) => (depth.get(b) ?? 0) - (depth.get(a) ?? 0));
  for (const uid of order) {
    const p = parentOf(uid);
    if (p === null) continue;
    const sum = (totals.get(p) ?? 0) + (totals.get(uid) ?? 0);
    if (!Number.isSafeInteger(sum)) throw new ChainSalesError("TOO_LARGE", "Chain sales are too large to add exactly.");
    totals.set(p, sum);
  }
  return totals;
}
