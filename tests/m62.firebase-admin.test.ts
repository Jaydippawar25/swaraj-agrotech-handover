import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * M6.2 D5 — the real `lib/firebase-admin.ts`, not a mock. Without the
 * service-account variables (emulator-only work, as the README describes) the
 * module must load, and `bucket()` must refuse a missing bucket name with
 * `code: "storage_not_configured"` and otherwise name the configured bucket.
 *
 * Every environment variable changed here is restored afterwards.
 */

const CHANGED = [
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'FIRESTORE_EMULATOR_HOST',
] as const;
const saved: Record<string, string | undefined> = {};

const BUCKET = 'demo-m62-firebase-admin.appspot.com';

type AdminModule = typeof import('@/lib/firebase-admin');
let admin: AdminModule | undefined;
let importError: unknown;

beforeAll(async () => {
  for (const key of CHANGED) saved[key] = process.env[key];
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  try {
    admin = await import('@/lib/firebase-admin');
  } catch (error) {
    importError = error;
  }
});

afterAll(() => {
  for (const key of CHANGED) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('lib/firebase-admin without a service account (D5)', () => {
  it('imports without throwing', () => {
    expect(importError).toBeUndefined();
    expect(admin?.db).toBeDefined();
    expect(admin?.auth).toBeDefined();
  });

  it('bucket() throws code storage_not_configured when the bucket name is unset', () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    expect(() => admin!.bucket()).toThrow(expect.objectContaining({ code: 'storage_not_configured' }));
  });

  it('bucket() returns the configured bucket when the name is set', () => {
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = BUCKET;
    expect(admin!.bucket().name).toBe(BUCKET);
  });
});
