/**
 * M6.1 B6 — a stand-in for `@/lib/firebase-admin` backed by the real Admin SDK
 * on the Firestore emulator, on a project of the test's own (so files running
 * in parallel never clear each other's data, M5.2 D11). Only ID-token
 * verification is faked, from a fixed token → uid map.
 *
 * Use inside a `vi.mock` factory (which cannot see outer variables):
 *   vi.mock('@/lib/firebase-admin', async () =>
 *     (await import('./helpers/emulator-admin')).emulatorAdmin('demo-…', { tok: 'uid' }));
 */

import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp, FieldValue, type Firestore } from 'firebase-admin/firestore';

export function emulatorAdmin(projectId: string, tokens: Record<string, string>) {
  const app = getApps().find((a) => a.name === projectId) ?? initializeApp({ projectId }, projectId);
  return {
    db: getFirestore(app),
    Timestamp,
    FieldValue,
    auth: {
      verifyIdToken: async (token: string) => {
        if (tokens[token]) return { uid: tokens[token] };
        throw new Error('Invalid token');
      },
    },
  };
}

/** Clears the named collections and writes `entries` in batches of 450. */
export async function reseed(
  db: Firestore,
  collections: string[],
  entries: Array<[collection: string, id: string, data: Record<string, unknown>]>
) {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  }
  for (const name of collections) await db.recursiveDelete(db.collection(name));
  for (let i = 0; i < entries.length; i += 450) {
    const batch = db.batch();
    for (const [collection, id, data] of entries.slice(i, i + 450)) batch.set(db.collection(collection).doc(id), data);
    await batch.commit();
  }
}

/** Calls a GET route handler with a bearer token and returns status and JSON body. */
export async function getJson(
  handler: (req: Request) => Promise<Response>,
  url: string,
  token: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await handler(new Request(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
