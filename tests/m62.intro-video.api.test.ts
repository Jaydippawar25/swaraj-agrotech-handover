import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { getStorage } from 'firebase-admin/storage';

/**
 * M6.2 C6b — `POST /api/admin/intro/video` (plan §2A), against the Firestore and
 * Storage emulators (`npm test` starts both). Project `demo-m62-intro-video`,
 * bucket `demo-m62-intro-video.appspot.com`, both set here, never from an env
 * file. Objects are placed with the Admin SDK, as the superadmin's direct
 * upload would leave them; the route then checks them.
 *
 * Covers: the switch (off: 503 for everyone, nothing touched); superadmin only;
 * MP4 and WebM accepted (content type, cache, a token URL that serves the file);
 * a wrong type deleted with 400; over 50 MB deleted with 413; a path outside
 * `intros/videos/` (or not a generated name) refused; a missing object 404; no
 * bucket 500.
 */

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

const PROJECT = 'demo-m62-intro-video';
const BUCKET = `${PROJECT}.appspot.com`;

vi.mock('@/lib/firebase-admin', async () => {
  const PROJECT_ID = 'demo-m62-intro-video';
  const base = (await import('./helpers/emulator-admin')).emulatorAdmin(PROJECT_ID, {
    super_token: 'sa1',
    admin_token: 'a1',
    client_token: 'c1',
    suspended_super_token: 'ss1',
  });
  const { getApps } = await import('firebase-admin/app');
  const { getStorage } = await import('firebase-admin/storage');
  const app = getApps().find((a) => a.name === PROJECT_ID)!;
  return {
    ...base,
    bucket: () => {
      const name = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      if (!name) throw Object.assign(new Error('Storage is not configured.'), { code: 'storage_not_configured' });
      return getStorage(app).bucket(name);
    },
  };
});

import { db as mockedDb, bucket as mockedBucket } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST } from '../app/api/admin/intro/video/route';
import { IMAGE_CACHE_CONTROL, downloadUrl } from '@/lib/uploads/image-server';

type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;
const db = mockedDb as unknown as Firestore;
const storage = () => (mockedBucket as unknown as () => Bucket)();

const MB = 1024 * 1024;
const MP4_PATH = 'intros/videos/11111111-1111-4111-8111-111111111111.mp4';
const WEBM_PATH = 'intros/videos/22222222-2222-4222-8222-222222222222.webm';

/** An MP4 header (`ftyp` at offset 4) padded to `size` bytes. */
function mp4(size = 64) {
  const bytes = Buffer.alloc(size);
  bytes.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  return bytes;
}
/** A WebM header (`1A 45 DF A3`) padded to `size` bytes. */
function webm(size = 64) {
  const bytes = Buffer.alloc(size);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
  return bytes;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** Places an object as a direct client upload would. */
async function place(path: string, bytes: Buffer, contentType = 'video/mp4') {
  await storage().file(path).save(bytes, { resumable: false, contentType });
}
async function exists(path: string) {
  return (await storage().file(path).exists())[0];
}

type Res = { status: number; body: Record<string, unknown> | null };
async function register(token: string, path: unknown): Promise<Res> {
  const res = await POST(
    new Request('http://localhost/api/admin/intro/video', {
      method: 'POST',
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    })
  );
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

const USERS: Array<[string, string, Record<string, unknown>]> = [
  ['users', 'sa1', { roles: ['superadmin'], status: 'active', name: 'Sam Super' }],
  ['users', 'a1', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Cleo Client' }],
  ['users', 'ss1', { roles: ['superadmin'], status: 'suspended', name: 'Sus Super' }],
];

const ENV_KEYS = ['NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED', 'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET'] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeAll(() => {
  if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST && !process.env.STORAGE_EMULATOR_HOST) {
    throw new Error('The Storage emulator is not running: run this suite through `npm test`.');
  }
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(async () => {
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = BUCKET;
  await reseed(db, ['users'], USERS);
  await storage().deleteFiles({ force: true });
});

describe('switch off (the v0.4.1 state)', () => {
  it('is 503 upload_not_enabled for every caller, and the object is untouched', async () => {
    delete process.env.NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED;
    await place(MP4_PATH, mp4());
    for (const token of ['super_token', 'admin_token', 'client_token', '']) {
      const { status, body } = await register(token, MP4_PATH);
      expect(status, token || 'no token').toBe(503);
      expect(body?.error).toBe('upload_not_enabled');
    }
    const [meta] = await storage().file(MP4_PATH).getMetadata();
    expect((meta.metadata as Record<string, string> | undefined)?.firebaseStorageDownloadTokens).toBeUndefined();
  });
});

describe('switch on', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED = 'true';
  });

  it('only an active superadmin may register', async () => {
    await place(MP4_PATH, mp4());
    for (const token of ['admin_token', 'client_token', 'suspended_super_token']) {
      expect((await register(token, MP4_PATH)).status, token).toBe(403);
    }
    expect((await register('', MP4_PATH)).status).toBe(401);
    expect(await exists(MP4_PATH)).toBe(true);
  });

  it('accepts MP4 and WebM by their bytes: content type, cache, a token URL that serves the file', async () => {
    for (const [path, bytes, type] of [
      [MP4_PATH, mp4(4096), 'video/mp4'],
      [WEBM_PATH, webm(4096), 'video/webm'],
    ] as const) {
      // The uploader's declared type is not trusted: the bytes decide.
      await place(path, bytes, 'application/octet-stream');
      const { status, body } = await register('super_token', path);
      expect(status, path).toBe(200);
      const url = body?.url as string;

      const [meta] = await storage().file(path).getMetadata();
      expect(meta.contentType).toBe(type);
      expect(meta.cacheControl).toBe(IMAGE_CACHE_CONTROL);
      const token = (meta.metadata as Record<string, string> | undefined)?.firebaseStorageDownloadTokens;
      expect(token).toMatch(/^[0-9a-f-]{36}$/);
      expect(url).toBe(downloadUrl(BUCKET, path, token!));

      const served = await fetch(url);
      expect(served.status).toBe(200);
      expect(Buffer.from(await served.arrayBuffer()).equals(bytes)).toBe(true);
      expect((await fetch(url.replace(/&token=[^&]+/, ''))).status).toBe(403);
    }
  });

  it('a wrong type is deleted and refused with 400 bad_video_type', async () => {
    for (const [path, bytes] of [
      [MP4_PATH, PNG],
      [WEBM_PATH, Buffer.from('just text, not a video at all')],
    ] as const) {
      await place(path, bytes);
      const { status, body } = await register('super_token', path);
      expect(status, path).toBe(400);
      expect(body?.error).toBe('bad_video_type');
      expect(await exists(path)).toBe(false);
    }
  });

  it('over 50 MB is deleted and refused with 413 video_too_large; exactly 50 MB is accepted', async () => {
    await place(MP4_PATH, mp4(50 * MB + 1));
    const over = await register('super_token', MP4_PATH);
    expect(over.status).toBe(413);
    expect(over.body?.error).toBe('video_too_large');
    expect(await exists(MP4_PATH)).toBe(false);

    await place(WEBM_PATH, webm(50 * MB), 'video/webm');
    expect((await register('super_token', WEBM_PATH)).status).toBe(200);
  });

  it('a path outside intros/videos/ or not a generated name is refused (400 invalid_path) and left alone', async () => {
    const elsewhere = 'products/2026-10/11111111-1111-4111-8111-111111111111.jpg';
    await place(elsewhere, mp4());
    for (const path of [
      elsewhere,
      'intros/11111111-1111-4111-8111-111111111111.mp4',
      'intros/videos/welcome.mp4',
      'intros/videos/11111111-1111-4111-8111-111111111111.mov',
      'intros/videos/../videos/11111111-1111-4111-8111-111111111111.mp4',
      'intros/videos/11111111-1111-4111-8111-111111111111.MP4',
      '',
      42,
      null,
    ]) {
      const { status, body } = await register('super_token', path);
      expect(status, String(path)).toBe(400);
      expect(body?.error).toBe('invalid_path');
    }
    expect(await exists(elsewhere)).toBe(true);
  });

  it('a missing object is 404 video_not_found', async () => {
    const { status, body } = await register('super_token', MP4_PATH);
    expect(status).toBe(404);
    expect(body?.error).toBe('video_not_found');
  });

  it('a missing bucket name is 500 storage_not_configured', async () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    const { status, body } = await register('super_token', MP4_PATH);
    expect(status).toBe(500);
    expect(body?.error).toBe('storage_not_configured');
  });
});
