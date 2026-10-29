import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { getStorage } from 'firebase-admin/storage';

/**
 * M6.2 CR-1 — `/api/admin/images` (plan §2, §6; SI-19), against the Firestore
 * and Storage emulators (`npm test` starts both). Project
 * `demo-m62-image-upload`, bucket `demo-m62-image-upload.appspot.com`, both
 * set here and never read from an env file.
 *
 * Covers: the switch (off: 503 for everyone, nothing written, DELETE a no-op),
 * who may upload what, the content check by magic bytes and size, what is
 * stored (path, type, cache, download token, a URL that serves the bytes), and
 * the reference-checked delete.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const PROJECT = 'demo-m62-image-upload';
const BUCKET = `${PROJECT}.appspot.com`;

vi.mock('@/lib/firebase-admin', async () => {
  const PROJECT_ID = 'demo-m62-image-upload';
  const base = (await import('./helpers/emulator-admin')).emulatorAdmin(PROJECT_ID, {
    admin_token: 'a1',
    super_token: 'sa1',
    client_token: 'c1',
    suspended_token: 's1',
    noprofile_token: 'ghost',
  });
  const { getApps } = await import('firebase-admin/app');
  const { getStorage } = await import('firebase-admin/storage');
  const app = getApps().find((a) => a.name === PROJECT_ID)!;
  return {
    ...base,
    // The same contract as lib/firebase-admin.ts `bucket()`, on this test's app.
    bucket: () => {
      const name = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      if (!name) throw Object.assign(new Error('Storage is not configured.'), { code: 'storage_not_configured' });
      return getStorage(app).bucket(name);
    },
  };
});

import { db as mockedDb, bucket as mockedBucket } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST, DELETE } from '../app/api/admin/images/route';
import { IMAGE_CACHE_CONTROL, downloadUrl } from '@/lib/uploads/image-server';

const db = mockedDb as unknown as Firestore;
type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;
const storage = () => (mockedBucket as unknown as () => Bucket)();

const MB = 1024 * 1024;
const b64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

// Real 1 × 1 images.
const PNG = b64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
const WEBP = b64('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=');
const JPEG = b64(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='
);
const GIF = new Uint8Array(Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;', 'latin1'));
const SVG = new Uint8Array(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>alert(1)</script></svg>'));
const TEXT = new Uint8Array(Buffer.from('just some text, renamed to look like a photo'));

/** JPEG magic followed by padding, `size` bytes in all. */
function bigJpeg(size: number) {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
}

type Result = { status: number; body: Record<string, unknown> | null };
async function read(res: Response): Promise<Result> {
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}
const auth = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));

function upload(
  token: string,
  bytes: Uint8Array<ArrayBuffer>,
  opts: { kind?: string; name?: string; type?: string; headers?: Record<string, string> } = {}
) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: opts.type ?? 'image/jpeg' }), opts.name ?? 'photo.jpg');
  const kind = opts.kind === undefined ? 'product' : opts.kind;
  return POST(
    new Request(`http://localhost/api/admin/images?kind=${kind}`, {
      method: 'POST',
      headers: { ...auth(token), ...(opts.headers ?? {}) },
      body: form,
    })
  ).then(read);
}

function remove(token: string, url: unknown) {
  return DELETE(
    new Request('http://localhost/api/admin/images', {
      method: 'DELETE',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
  ).then(read);
}

async function storedNames(prefix = '') {
  const [files] = await storage().getFiles({ prefix });
  return files.map((f) => f.name);
}

const USERS: Array<[string, string, Record<string, unknown>]> = [
  ['users', 'a1', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
  ['users', 'sa1', { roles: ['superadmin'], status: 'active', name: 'Sam Super' }],
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Cleo Client' }],
  ['users', 's1', { roles: ['admin'], status: 'suspended', name: 'Sus Pended' }],
];

const ENV_KEYS = ['NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED', 'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET'] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeAll(async () => {
  if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST && !process.env.STORAGE_EMULATOR_HOST) {
    throw new Error('The Storage emulator is not running: run this suite through `npm test`.');
  }
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = BUCKET;
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(async () => {
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = BUCKET;
  await reseed(db, ['users', 'products'], USERS);
  await storage().deleteFiles({ force: true });
});

describe('switch off (the v0.4.1 state)', () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED;
  });

  it('POST is 503 upload_not_enabled for every caller, and nothing is written', async () => {
    for (const token of ['admin_token', 'super_token', 'client_token', 'suspended_token', '']) {
      const { status, body } = await upload(token, JPEG);
      expect(status, token || 'no token').toBe(503);
      expect(body?.error).toBe('upload_not_enabled');
    }
    expect(await storedNames()).toEqual([]);
  });

  it('is off for any value other than exactly "true"', async () => {
    for (const value of ['', 'false', '1', 'TRUE', 'yes']) {
      process.env.NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED = value;
      expect((await upload('admin_token', JPEG)).status, value).toBe(503);
    }
    expect(await storedNames()).toEqual([]);
  });

  it('DELETE is a 204 no-op, even for a caller who could not delete and a URL that is not ours', async () => {
    await storage().file('products/2026-10/00000000-0000-4000-8000-000000000000.jpg').save(Buffer.from(JPEG));
    expect((await remove('client_token', 'https://example.com/a.jpg')).status).toBe(204);
    expect((await remove('', 'anything')).status).toBe(204);
    expect(await storedNames()).toEqual(['products/2026-10/00000000-0000-4000-8000-000000000000.jpg']);
  });
});

describe('switch on', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_IMAGE_UPLOAD_ENABLED = 'true';
  });

  describe('who may upload', () => {
    it('admin and superadmin may upload product images', async () => {
      expect((await upload('admin_token', JPEG)).status).toBe(201);
      expect((await upload('super_token', PNG)).status).toBe(201);
      expect(await storedNames('products/')).toHaveLength(2);
    });

    it('only a superadmin may upload intro images', async () => {
      const admin = await upload('admin_token', JPEG, { kind: 'intro' });
      expect(admin.status).toBe(403);
      expect(admin.body?.error).toBe('forbidden');
      expect((await upload('super_token', JPEG, { kind: 'intro' })).status).toBe(201);
      expect(await storedNames('intros/')).toHaveLength(1);
    });

    it('a client is refused for both kinds', async () => {
      expect((await upload('client_token', JPEG)).status).toBe(403);
      expect((await upload('client_token', JPEG, { kind: 'intro' })).status).toBe(403);
    });

    it('a suspended account, a caller with no profile and no token are refused', async () => {
      const suspended = await upload('suspended_token', JPEG);
      expect(suspended.status).toBe(403);
      expect(suspended.body?.code).toBe('ACCOUNT_SUSPENDED');
      expect((await upload('noprofile_token', JPEG)).status).toBe(403);
      expect((await upload('', JPEG)).status).toBe(401);
    });

    it('an unknown or missing kind is 400 invalid_kind', async () => {
      for (const kind of ['avatar', 'products', '', 'PRODUCT']) {
        const { status, body } = await upload('super_token', JPEG, { kind });
        expect(status, kind).toBe(400);
        expect(body?.error).toBe('invalid_kind');
      }
    });

    it('nothing is stored by any refused request', async () => {
      await upload('client_token', JPEG);
      await upload('admin_token', JPEG, { kind: 'intro' });
      await upload('suspended_token', JPEG);
      expect(await storedNames()).toEqual([]);
    });
  });

  describe('content, by magic bytes', () => {
    it('refuses a GIF, an SVG and a text file, whatever they are called', async () => {
      for (const [bytes, name, type] of [
        [GIF, 'photo.gif', 'image/gif'],
        [SVG, 'photo.svg', 'image/svg+xml'],
        [TEXT, 'photo.jpg', 'image/jpeg'],
        [SVG, 'photo.png', 'image/png'],
      ] as const) {
        const { status, body } = await upload('admin_token', bytes, { name, type });
        expect(status, name).toBe(400);
        expect(body?.error).toBe('bad_image_type');
      }
      expect(await storedNames()).toEqual([]);
    });

    it('refuses an image over 2 MB with 413 image_too_large, and accepts exactly 2 MB', async () => {
      const over = await upload('admin_token', bigJpeg(2 * MB + 1));
      expect(over.status).toBe(413);
      expect(over.body?.error).toBe('image_too_large');
      expect((await upload('admin_token', bigJpeg(2 * MB))).status).toBe(201);
      expect(await storedNames()).toHaveLength(1);
    });

    it('refuses a body far over the limit without reading it all (no Content-Length sent)', async () => {
      const { status, body } = await upload('admin_token', bigJpeg(5 * MB));
      expect(status).toBe(413);
      expect(body?.error).toBe('image_too_large');
    });

    it('refuses a declared Content-Length over the limit before reading the body', async () => {
      const { status, body } = await upload('admin_token', JPEG, { headers: { 'Content-Length': String(10 * MB) } });
      expect(status).toBe(413);
      expect(body?.error).toBe('image_too_large');
      expect(await storedNames()).toEqual([]);
    });

    it('needs exactly one file in the `file` field', async () => {
      const empty = await POST(
        new Request('http://localhost/api/admin/images?kind=product', { method: 'POST', headers: auth('admin_token'), body: new FormData() })
      ).then(read);
      expect(empty.status).toBe(400);
      expect(empty.body?.error).toBe('missing_file');

      const two = new FormData();
      two.append('file', new Blob([JPEG]), 'a.jpg');
      two.append('file', new Blob([PNG]), 'b.png');
      const twice = await POST(
        new Request('http://localhost/api/admin/images?kind=product', { method: 'POST', headers: auth('admin_token'), body: two })
      ).then(read);
      expect(twice.status).toBe(400);
      expect(twice.body?.error).toBe('missing_file');

      const notMultipart = await POST(
        new Request('http://localhost/api/admin/images?kind=product', {
          method: 'POST',
          headers: { ...auth('admin_token'), 'Content-Type': 'application/json' },
          body: '{}',
        })
      ).then(read);
      expect(notMultipart.status).toBe(400);
      expect(notMultipart.body?.error).toBe('invalid_form');
    });

    it('stores real JPEG, PNG and WebP with the detected type, a download token and a URL that serves the bytes', async () => {
      for (const [bytes, type, ext] of [
        [JPEG, 'image/jpeg', 'jpg'],
        [PNG, 'image/png', 'png'],
        [WEBP, 'image/webp', 'webp'],
      ] as const) {
        // The declared name and type are deliberately wrong: only the bytes count.
        const { status, body } = await upload('admin_token', bytes, { name: 'upload.gif', type: 'application/octet-stream' });
        expect(status, type).toBe(201);
        const url = body?.url as string;

        const month = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
        const names = await storedNames(`products/${month}/`);
        const name = names.find((n) => url.includes(encodeURIComponent(n)));
        expect(name, type).toMatch(new RegExp(`^products/${month}/[0-9a-f-]{36}\\.${ext}$`));

        const file = storage().file(name!);
        const [meta] = await file.getMetadata();
        expect(meta.contentType).toBe(type);
        expect(meta.cacheControl).toBe(IMAGE_CACHE_CONTROL);
        const token = (meta.metadata as Record<string, string> | undefined)?.firebaseStorageDownloadTokens;
        expect(token).toMatch(/^[0-9a-f-]{36}$/);

        // The download-token URL serves the bytes, despite deny-all storage.rules;
        // without its token, or with another, the same object is refused.
        expect(url).toBe(downloadUrl(BUCKET, name!, token!));
        const served = await fetch(url);
        expect(served.status).toBe(200);
        expect(served.headers.get('content-type')).toBe(type);
        expect(new Uint8Array(await served.arrayBuffer())).toEqual(bytes);
        expect((await fetch(url.replace(/token=[^&]+/, 'token=00000000-0000-4000-8000-000000000000'))).status).toBe(403);
        expect((await fetch(url.replace(/&token=[^&]+/, ''))).status).toBe(403);
      }
    });

    it('a missing bucket name is 500 storage_not_configured, never a silent failure', async () => {
      delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      const { status, body } = await upload('admin_token', JPEG);
      expect(status).toBe(500);
      expect(body?.error).toBe('storage_not_configured');
    });
  });

  describe('DELETE — removing a replaced product image', () => {
    async function uploaded(kind = 'product', token = 'admin_token') {
      const { status, body } = await upload(token, JPEG, { kind });
      expect(status).toBe(201);
      return body!.url as string;
    }

    it('deletes an unreferenced image of ours, and a second delete is still 204', async () => {
      const url = await uploaded();
      expect(await storedNames('products/')).toHaveLength(1);
      expect((await remove('admin_token', url)).status).toBe(204);
      expect(await storedNames('products/')).toEqual([]);
      expect((await remove('super_token', url)).status).toBe(204);
    });

    it('refuses while a product still references the image (409 image_in_use), and keeps the file', async () => {
      const url = await uploaded();
      await db.collection('products').doc('p1').set({ name: 'Seeds', imageUrl: url, active: true });
      const { status, body } = await remove('admin_token', url);
      expect(status).toBe(409);
      expect(body?.error).toBe('image_in_use');
      expect(await storedNames('products/')).toHaveLength(1);
    });

    it('refuses a URL that is not ours: another host, another bucket, a malformed or non-string value', async () => {
      const url = await uploaded();
      const otherBucket = url.replace(`/b/${BUCKET}/`, '/b/someone-else.appspot.com/');
      for (const candidate of [
        'https://example.com/products/a.jpg',
        url.replace(/^http:\/\/[^/]+/, 'https://evil.example'),
        otherBucket,
        'not a url',
        '',
        42,
        null,
      ]) {
        const { status, body } = await remove('admin_token', candidate);
        expect(status, String(candidate)).toBe(400);
        expect(body?.error).toBe('not_our_image');
      }
      expect(await storedNames('products/')).toHaveLength(1);
    });

    it('refuses our own URL outside products/ (an intro image), and a path we could not have written', async () => {
      const intro = await uploaded('intro', 'super_token');
      expect((await remove('super_token', intro)).status).toBe(400);
      expect(await storedNames('intros/')).toHaveLength(1);

      const traversal = downloadUrl(BUCKET, 'products/../intros/x.jpg', 'tok');
      expect((await remove('admin_token', traversal)).status).toBe(400);
      const foreignName = downloadUrl(BUCKET, 'products/2026-10/evil.jpg', 'tok');
      expect((await remove('admin_token', foreignName)).status).toBe(400);
    });

    it('only admins and superadmins may delete', async () => {
      const url = await uploaded();
      expect((await remove('client_token', url)).status).toBe(403);
      expect((await remove('suspended_token', url)).status).toBe(403);
      expect((await remove('', url)).status).toBe(401);
      expect(await storedNames('products/')).toHaveLength(1);
    });
  });
});
