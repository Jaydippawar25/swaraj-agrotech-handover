/**
 * M5.1a live-data audit — pure check functions.
 *
 * This module is deliberately side-effect free: every export is a pure function
 * that takes plain JavaScript objects and returns findings. It never touches
 * Firestore, the filesystem, the network or the clock (a `now` value is always
 * passed in). That keeps it unit-testable and makes the read-only guarantee in
 * `m51a-live-audit.mjs` easy to verify.
 *
 * Findings carry uids only — never names, emails or phone numbers (§9.1).
 */

export const ALLOWED_ROLES = ["superadmin", "admin", "client"];
export const ALLOWED_STATUS = ["active", "suspended"];
export const INVITABLE_ROLES = ["client", "admin"];

export const SEVERITY = {
  BLOCKER: "blocker",
  HIGH: "high",
  MEDIUM: "medium",
  INFO: "info",
};

/** Shape of the dataset every check consumes. All arrays default to empty. */
function normalizeData(data = {}) {
  return {
    users: data.users || [],
    invites: data.invites || [],
    orders: data.orders || [],
    commissions: data.commissions || [],
    productListings: data.productListings || [],
    settings: data.settings || {},
    now: data.now || 0,
  };
}

function result(id, title, severity, deployBlocker, findings, note) {
  return { id, title, severity, deployBlocker, count: findings.length, findings, note };
}

function hasRole(user, role) {
  return Array.isArray(user?.roles) && user.roles.includes(role);
}

/** A1 — roles missing / not an array / empty / unknown value / duplicates. */
export function checkA1InvalidRoles(data) {
  const { users } = normalizeData(data);
  const findings = [];
  for (const u of users) {
    const reasons = [];
    if (!("roles" in u) || u.roles === undefined || u.roles === null) {
      reasons.push("roles missing");
    } else if (!Array.isArray(u.roles)) {
      reasons.push("roles is not an array");
    } else {
      if (u.roles.length === 0) reasons.push("roles is empty");
      const unknown = u.roles.filter((r) => !ALLOWED_ROLES.includes(r));
      if (unknown.length) reasons.push(`unknown role(s): ${JSON.stringify(unknown)}`);
      if (new Set(u.roles).size !== u.roles.length) reasons.push("duplicate roles");
    }
    if (reasons.length) findings.push({ uid: u.id, roles: u.roles, reasons });
  }
  return result(
    "A1",
    "Users with invalid roles",
    SEVERITY.HIGH,
    false,
    findings,
    "I-04: roles were writable without an allowlist before v0.3.1."
  );
}

/** A2 — every superadmin, with the provenance needed to judge legitimacy. */
export function checkA2Superadmins(data) {
  const { users, invites } = normalizeData(data);
  const inviteById = new Map(invites.map((i) => [i.id, i]));
  const findings = users
    .filter((u) => hasRole(u, "superadmin"))
    .map((u) => {
      const invite = u.sponsorInviteToken ? inviteById.get(u.sponsorInviteToken) : undefined;
      return {
        uid: u.id,
        roles: u.roles,
        status: u.status ?? null,
        createdBy: u.createdBy ?? null,
        sponsorInviteToken: u.sponsorInviteToken ?? null,
        inviteRole: invite ? (invite.role ?? "client") : null,
        inviteFound: Boolean(invite),
        suspiciousInviteRole: Boolean(invite && (invite.role ?? "client") !== "client" && (invite.role ?? "client") !== "admin"),
      };
    });
  return result(
    "A2",
    "All superadmin accounts (owner must confirm each is legitimate)",
    SEVERITY.HIGH,
    false,
    findings,
    "I-01 exploitation check. Any account whose invite role was 'superadmin' was created through the escalation hole."
  );
}

/** A3 — status missing or outside {active, suspended}. DEPLOY BLOCKER (A5 fail-closed). */
export function checkA3InvalidStatus(data) {
  const { users } = normalizeData(data);
  const findings = users
    .filter((u) => !ALLOWED_STATUS.includes(u.status))
    .map((u) => ({
      uid: u.id,
      status: u.status ?? null,
      roles: u.roles,
      reason: u.status === undefined || u.status === null ? "status missing" : "status not in {active,suspended}",
    }));
  return result(
    "A3",
    "Users with a missing or unknown status",
    SEVERITY.BLOCKER,
    true,
    findings,
    "DEPLOY BLOCKER: v0.3.1 fails closed on status (A5). These users would be locked out of every mutating action."
  );
}

/** A4 — sponsorId points at a user that does not exist. */
export function checkA4MissingSponsor(data) {
  const { users } = normalizeData(data);
  const ids = new Set(users.map((u) => u.id));
  const findings = users
    .filter((u) => u.sponsorId != null && u.sponsorId !== "" && !ids.has(u.sponsorId))
    .map((u) => ({ uid: u.id, sponsorId: u.sponsorId }));
  return result("A4", "Users whose sponsor does not exist", SEVERITY.HIGH, false, findings, "I-02");
}

/** A5 — self-sponsorship. */
export function checkA5SelfSponsor(data) {
  const { users } = normalizeData(data);
  const findings = users
    .filter((u) => u.sponsorId != null && u.sponsorId === u.id)
    .map((u) => ({ uid: u.id, sponsorId: u.sponsorId }));
  return result("A5", "Users who sponsor themselves", SEVERITY.HIGH, false, findings, "I-02");
}

/** A6 — sponsor exists but lacks the client role. */
export function checkA6SponsorNotClient(data) {
  const { users } = normalizeData(data);
  const byId = new Map(users.map((u) => [u.id, u]));
  const findings = [];
  for (const u of users) {
    if (u.sponsorId == null || u.sponsorId === "" || u.sponsorId === u.id) continue;
    const sponsor = byId.get(u.sponsorId);
    if (!sponsor) continue; // A4 covers this
    if (!hasRole(sponsor, "client")) {
      findings.push({ uid: u.id, sponsorId: u.sponsorId, sponsorRoles: sponsor.roles ?? null });
    }
  }
  return result(
    "A6",
    "Users whose sponsor is not client-capable",
    SEVERITY.MEDIUM,
    false,
    findings,
    "D2: sponsors must hold the client role. Pre-v0.3.1 invites from plain admins produced these."
  );
}

/**
 * A7 — cycles of length >= 2 in the sponsor graph.
 * Self-loops (sponsorId === uid) are a cycle too, but A5 already reports them;
 * excluding them here keeps each record in exactly one check.
 */
export function checkA7SponsorCycles(data) {
  const { users } = normalizeData(data);
  const byId = new Map(users.map((u) => [u.id, u]));
  const state = new Map(); // uid -> 'visiting' | 'done'
  const cycles = [];
  const seenCycleKeys = new Set();

  for (const start of users) {
    if (state.get(start.id)) continue;
    const path = [];
    const indexInPath = new Map();
    let current = start.id;

    while (current != null && current !== "") {
      if (indexInPath.has(current)) {
        const cycle = path.slice(indexInPath.get(current));
        // Canonical key so the same cycle found from different entry points dedupes.
        const key = [...cycle].sort().join(">");
        if (cycle.length >= 2 && !seenCycleKeys.has(key)) {
          seenCycleKeys.add(key);
          cycles.push({ members: cycle, length: cycle.length });
        }
        break;
      }
      if (state.get(current) === "done") break;
      if (!byId.has(current)) break; // dangling sponsor, A4 covers it

      indexInPath.set(current, path.length);
      path.push(current);
      current = byId.get(current).sponsorId ?? null;
    }

    for (const uid of path) state.set(uid, "done");
  }

  return result(
    "A7",
    "Cycles in the sponsor graph",
    SEVERITY.HIGH,
    false,
    cycles,
    "I-02/I-03: a cycle truncates commission chains and previously caused duplicate commission IDs."
  );
}

/** A8 — users edited through the unvalidated PATCH path. */
export function checkA8EditedUsers(data) {
  const { users, invites } = normalizeData(data);
  const inviteById = new Map(invites.map((i) => [i.id, i]));
  const findings = [];
  for (const u of users) {
    const reasons = [];
    const invite = u.sponsorInviteToken ? inviteById.get(u.sponsorInviteToken) : undefined;
    if (invite) {
      const inviteSponsor = invite.sponsorId ?? null;
      const userSponsor = u.sponsorId ?? null;
      if (inviteSponsor !== userSponsor) {
        reasons.push(`sponsorId differs from invite (invite=${inviteSponsor}, user=${userSponsor})`);
      }
    }
    if ("updatedAt" in u && u.updatedAt != null) reasons.push("has updatedAt (written by the admin PATCH path)");
    if (reasons.length) findings.push({ uid: u.id, reasons });
  }
  return result(
    "A8",
    "Users modified through the admin PATCH path",
    SEVERITY.INFO,
    false,
    findings,
    "Context for I-02/I-04: these documents were changed by an API that did not validate its input."
  );
}

/** A9 — invite anomalies, with live escalation vectors flagged. */
export function checkA9BadInvites(data) {
  const { invites, users, now } = normalizeData(data);
  const byId = new Map(users.map((u) => [u.id, u]));
  const findings = [];
  for (const inv of invites) {
    const reasons = [];
    const role = inv.role ?? "client";
    const roleMissing = inv.role === undefined || inv.role === null;

    if (!INVITABLE_ROLES.includes(role)) reasons.push(`role not invitable: ${JSON.stringify(inv.role)}`);
    else if (roleMissing) reasons.push("role field missing (defaults to client)");

    if (role === "admin") {
      const creator = inv.createdBy ? byId.get(inv.createdBy) : undefined;
      if (!creator) reasons.push("admin invite whose creator no longer exists");
      else if (!hasRole(creator, "superadmin")) reasons.push("admin invite created by a non-superadmin");
    }

    if (!reasons.length) continue;

    const expiresAtMs = toMillis(inv.expiresAt);
    const pending = inv.status === "pending";
    const unexpired = expiresAtMs == null ? true : expiresAtMs > now;
    const live = pending && unexpired && !INVITABLE_ROLES.includes(role);

    findings.push({
      token: inv.id,
      role: inv.role ?? null,
      status: inv.status ?? null,
      createdBy: inv.createdBy ?? null,
      expiresAt: expiresAtMs,
      liveEscalationVector: live,
      reasons,
    });
  }
  const live = findings.filter((f) => f.liveEscalationVector).length;
  return result(
    "A9",
    "Invite anomalies",
    live > 0 ? SEVERITY.BLOCKER : SEVERITY.HIGH,
    live > 0,
    findings,
    live > 0
      ? `DEPLOY BLOCKER: ${live} pending, unexpired invite(s) carry a non-invitable role and can still be redeemed until the rules are deployed.`
      : "I-01: no live escalation vectors found."
  );
}

/** A10 — users created from an invite whose role was superadmin or junk. */
export function checkA10EscalatedUsers(data) {
  const { users, invites } = normalizeData(data);
  const inviteById = new Map(invites.map((i) => [i.id, i]));
  const findings = [];
  for (const u of users) {
    if (!u.sponsorInviteToken) continue;
    const invite = inviteById.get(u.sponsorInviteToken);
    if (!invite) continue;
    const role = invite.role ?? "client";
    if (!INVITABLE_ROLES.includes(role)) {
      findings.push({
        uid: u.id,
        roles: u.roles ?? null,
        sponsorInviteToken: u.sponsorInviteToken,
        inviteRole: invite.role ?? null,
        createdBy: invite.createdBy ?? null,
      });
    }
  }
  return result(
    "A10",
    "Users created from an invite with a non-invitable role",
    SEVERITY.BLOCKER,
    findings.length > 0,
    findings,
    "I-01: each of these accounts was created through the escalation hole. Revoke manually if illegitimate."
  );
}

/** A11 — paid orders whose commissions do not sum to the recorded pool. */
export function checkA11CommissionConservation(data) {
  const { orders, commissions } = normalizeData(data);
  const byOrder = new Map();
  for (const c of commissions) {
    if (!byOrder.has(c.orderId)) byOrder.set(c.orderId, []);
    byOrder.get(c.orderId).push(c);
  }
  const findings = [];
  for (const o of orders) {
    if (o.status !== "paid") continue;
    const list = byOrder.get(o.id) || [];
    const active = list.filter((c) => c.status !== "reversed");
    if (active.length === 0) continue; // A13 covers this
    const pool = active[0].commissionPoolPaise;
    if (typeof pool !== "number") continue;
    const sum = active.reduce((acc, c) => acc + (c.amountPaise || 0), 0);
    if (sum !== pool) {
      findings.push({
        orderId: o.id,
        commissionPoolPaise: pool,
        sumAmountPaise: sum,
        shortfallPaise: pool - sum,
        recipientCount: active.length,
        distinctRecipients: new Set(active.map((c) => c.recipientId)).size,
      });
    }
  }
  return result(
    "A11",
    "Paid orders whose commissions do not sum to the pool",
    SEVERITY.HIGH,
    false,
    findings,
    "I-03: a sponsor cycle collapsed duplicate commission IDs, under-distributing the pool."
  );
}

/** A12 — settings/commission present and structurally valid. DEPLOY BLOCKER. */
export function checkA12CommissionConfig(data) {
  const { settings } = normalizeData(data);
  const cfg = settings.commission;
  const reasons = [];
  if (!cfg) {
    reasons.push("settings/commission does not exist");
  } else {
    if (typeof cfg.overallPercentage !== "number" || !Number.isFinite(cfg.overallPercentage)) {
      reasons.push("overallPercentage is not a finite number");
    }
    for (const n of [1, 2, 3, 4, 5]) {
      const key = `length${n}`;
      const dist = cfg.distributions?.[key];
      if (!Array.isArray(dist)) {
        reasons.push(`distributions.${key} is not an array`);
        continue;
      }
      if (dist.length !== n) reasons.push(`distributions.${key} has ${dist.length} entries, expected ${n}`);
      const sum = dist.reduce((a, b) => a + (typeof b === "number" ? b : NaN), 0);
      if (!Number.isFinite(sum) || Math.abs(sum - 100) > 1e-9) {
        reasons.push(`distributions.${key} sums to ${sum}, expected 100`);
      }
    }
  }
  const findings = reasons.map((reason) => ({ reason }));
  return result(
    "A12",
    "Commission configuration validity",
    SEVERITY.BLOCKER,
    findings.length > 0,
    findings,
    findings.length > 0
      ? "DEPLOY BLOCKER: after v0.3.1 checkout fails closed (503) when the commission config is missing or invalid."
      : "settings/commission is present and valid."
  );
}

/** A13 — paid orders with no commissions and/or no commissionSnapshot. */
export function checkA13OrdersMissingCommissions(data) {
  const { orders, commissions } = normalizeData(data);
  const orderIdsWithCommissions = new Set(commissions.map((c) => c.orderId));
  const findings = [];
  for (const o of orders) {
    if (o.status !== "paid") continue;
    const reasons = [];
    if (!orderIdsWithCommissions.has(o.id)) reasons.push("no commission records");
    if (!o.commissionSnapshot) reasons.push("no commissionSnapshot");
    if (reasons.length) findings.push({ orderId: o.id, amountPaise: o.amountPaise ?? null, reasons });
  }
  return result(
    "A13",
    "Paid orders with missing commissions or snapshot",
    SEVERITY.HIGH,
    false,
    findings,
    "I-16: evidence that an order was marked paid while the commission config was absent."
  );
}

/** A14 — users without the client role who still sponsor or still have listings. */
export function checkA14ClientRemovedWithDependents(data) {
  const { users, productListings } = normalizeData(data);
  const downlineCount = new Map();
  for (const u of users) {
    if (u.sponsorId == null || u.sponsorId === "" || u.sponsorId === u.id) continue;
    downlineCount.set(u.sponsorId, (downlineCount.get(u.sponsorId) || 0) + 1);
  }
  const listingCount = new Map();
  for (const l of productListings) {
    if (l.active !== true) continue;
    listingCount.set(l.sellerId, (listingCount.get(l.sellerId) || 0) + 1);
  }
  const findings = [];
  for (const u of users) {
    if (hasRole(u, "client")) continue;
    const downline = downlineCount.get(u.id) || 0;
    const listings = listingCount.get(u.id) || 0;
    if (downline > 0 || listings > 0) {
      findings.push({ uid: u.id, roles: u.roles ?? null, downlineCount: downline, activeListingCount: listings });
    }
  }
  return result(
    "A14",
    "Non-client users with a downline or active listings",
    SEVERITY.MEDIUM,
    false,
    findings,
    "A6(c) context: v0.3.1 refuses to remove the client role from a user who sponsors others."
  );
}

function toMillis(value) {
  if (value == null) return null;
  if (typeof value === "number") return value;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value._seconds === "number") return value._seconds * 1000;
  if (typeof value.seconds === "number") return value.seconds * 1000;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export const ALL_CHECKS = [
  checkA1InvalidRoles,
  checkA2Superadmins,
  checkA3InvalidStatus,
  checkA4MissingSponsor,
  checkA5SelfSponsor,
  checkA6SponsorNotClient,
  checkA7SponsorCycles,
  checkA8EditedUsers,
  checkA9BadInvites,
  checkA10EscalatedUsers,
  checkA11CommissionConservation,
  checkA12CommissionConfig,
  checkA13OrdersMissingCommissions,
  checkA14ClientRemovedWithDependents,
];

/** Runs every check and returns a report object. Pure. */
export function runAllChecks(data) {
  const results = ALL_CHECKS.map((fn) => fn(data));
  const blockers = results.filter((r) => r.deployBlocker && r.count > 0);
  return {
    generatedFrom: {
      users: normalizeData(data).users.length,
      invites: normalizeData(data).invites.length,
      orders: normalizeData(data).orders.length,
      commissions: normalizeData(data).commissions.length,
      productListings: normalizeData(data).productListings.length,
    },
    totalFindings: results.reduce((a, r) => a + r.count, 0),
    deployBlockers: blockers.map((b) => b.id),
    canDeploy: blockers.length === 0,
    results,
  };
}

/** Renders a report object as Markdown. Pure. */
export function renderMarkdown(report, meta = {}) {
  const lines = [];
  lines.push("# M5.1a Live Data Audit");
  lines.push("");
  lines.push(`**Generated:** ${meta.generatedAt || "(unknown)"}  `);
  lines.push(`**Project:** ${meta.projectId || "(unknown)"}  `);
  lines.push(`**Mode:** READ-ONLY — this script performs no writes.`);
  lines.push("");
  lines.push(
    `**Documents scanned:** ${report.generatedFrom.users} users · ${report.generatedFrom.invites} invites · ` +
      `${report.generatedFrom.orders} orders · ${report.generatedFrom.commissions} commissions · ` +
      `${report.generatedFrom.productListings} listings`
  );
  lines.push("");
  lines.push(
    report.canDeploy
      ? "## ✅ No deploy blockers found"
      : `## ⛔ DEPLOY BLOCKED — unresolved: ${report.deployBlockers.join(", ")}`
  );
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Check | Title | Findings | Severity | Deploy blocker |");
  lines.push("|---|---|---:|---|---|");
  for (const r of report.results) {
    lines.push(
      `| ${r.id} | ${r.title} | ${r.count} | ${r.severity} | ${r.deployBlocker && r.count > 0 ? "**YES**" : "no"} |`
    );
  }
  lines.push("");
  lines.push("## Details");
  for (const r of report.results) {
    lines.push("");
    lines.push(`### ${r.id} — ${r.title}`);
    lines.push("");
    if (r.note) {
      lines.push(`_${r.note}_`);
      lines.push("");
    }
    if (r.count === 0) {
      lines.push("No findings.");
      continue;
    }
    lines.push("```json");
    lines.push(JSON.stringify(r.findings, null, 2));
    lines.push("```");
  }
  lines.push("");
  lines.push("## Proposed repairs (NOT executed)");
  lines.push("");
  lines.push("This audit never writes. Each line below is a suggestion for the owner to approve separately (§9.4).");
  lines.push("");
  for (const r of report.results) {
    if (r.count === 0) continue;
    lines.push(`- **${r.id}** (${r.count}): ${repairHint(r.id)}`);
  }
  lines.push("");
  return lines.join("\n");
}

function repairHint(id) {
  switch (id) {
    case "A1": return "Set each listed user's roles to a valid subset of {superadmin, admin, client} via the console.";
    case "A2": return "Confirm every superadmin is legitimate; revoke the rest manually in the Firebase console.";
    case "A3": return "Set `status: \"active\"` (or \"suspended\") on each listed user BEFORE deploying v0.3.1.";
    case "A4": return "Clear the dangling sponsorId to null, then reassign through the validated API.";
    case "A5": return "Set sponsorId to null through the API, then reassign to a real client sponsor.";
    case "A6": return "Either grant the sponsor the client role or move the downline to a client-capable sponsor.";
    case "A7": return "Break each cycle by setting one member's sponsorId to null through the API, then reassign.";
    case "A8": return "Informational only — review whether each edit was intended.";
    case "A9": return "Delete the listed invites (especially any flagged liveEscalationVector) before deploying.";
    case "A10": return "Review each account; revoke illegitimate superadmin/junk roles in the Firebase console.";
    case "A11": return "Repair the sponsor cycle first, then decide whether to top up the under-distributed pools.";
    case "A12": return "Create or fix settings/commission through /admin/commission BEFORE deploying v0.3.1.";
    case "A13": return "Investigate each order. A paid order must have commissions (SI-9); restoring them is a manual, owner-approved repair (M7-4), not an app endpoint.";
    case "A14": return "Restore the client role, or migrate the downline/listings before removing it.";
    default: return "Review manually.";
  }
}
