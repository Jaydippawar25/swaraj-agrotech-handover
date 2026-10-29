@AGENTS.md

# Environment boundary (binding until M7)

Until milestone **M7**, use only the **Firestore emulator** and the **dev/demo Firebase project**.

- **Never** request, create or use production credentials, production service accounts, or
  production project IDs.
- **Never** deploy the app or `firestore.rules` to production.
- **Never** run the data-audit tool (`scripts/audit/m51a-live-audit.mjs`) against anything but the
  emulator. It is emulator-only by code: `npm run audit:emulator`.
- Checkpoints `v0.x.x` produced before M7 are **development/demo checkpoints**, not releases.
- Checkpoint archives are built with `git archive` from a committed tree, written **outside** the
  repository, and must never contain `.env*`, key files, `node_modules`, `.next`, `audit/live/`,
  logs or other archives.

**Anything that requires production access is an M7 task — stop and report it.** Do not improvise
a workaround, and do not substitute the application's own service account for a production one.

Full detail: `docs/ARCHITECTURE.md` → "Environment boundary (M1–M6 vs M7)"; plan `§0A` and `§13`.
