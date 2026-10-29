/**
 * M6.2 CR-1 — the image upload switch (plan §2).
 *
 * Off unless `NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED` is exactly "true". v0.4.1 ships
 * with it unset: the dev project is on the Spark plan, and Firebase Storage needs
 * Blaze (plan Q1). The forms and `/api/admin/images` both ask this one function.
 *
 * Written as a literal `process.env.NEXT_PUBLIC_…` access so Next.js can inline
 * it into client bundles (the value is fixed at build time there), and read at
 * call time rather than at module load so tests can switch it.
 */
export function imageUploadEnabled(): boolean {
  return process.env.NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED === "true";
}
