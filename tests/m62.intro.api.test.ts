import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.2 CR-3 — the intro APIs (plan §2A Rev 6: one screen with a video; §5.3,
 * §6), against the Firestore emulator (project `demo-m62-intro`) with the real
 * routes:
 * - `/api/admin/intro`: superadmin-only editing, validation, the stored shape
 *   (no editor uid); an old slide-shaped document reads as null;
 * - `/api/me/intro`: show only to an active client who hasn't seen an enabled,
 *   valid intro;
 * - `/api/me/intro-seen`: the caller's own `introSeen` doc, idempotent, and no
 *   user document written. Once seen, never shown again, even after an edit.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m62-intro', {
    client_token: 'c1',
    client2_token: 'c2',
    both_token: 'ac1',
    admin_token: 'a1',
    super_token: 'sa1',
    suspended_token: 's1',
    suspended_super_token: 'ss1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET as AdminGET, POST as AdminPOST } from '../app/api/admin/intro/route';
import { GET as MeGET } from '../app/api/me/intro/route';
import { POST as SeenPOST } from '../app/api/me/intro-seen/route';

const db = mockedDb as unknown as Firestore;

const USERS: Array<[string, string, Record<string, unknown>]> = [
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Cleo Client' }],
  ['users', 'c2', { roles: ['client'], status: 'active', name: 'Cara Client' }],
  ['users', 'ac1', { roles: ['admin', 'client'], status: 'active', name: 'Cass Both' }],
  ['users', 'a1', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
  ['users', 'sa1', { roles: ['superadmin'], status: 'active', name: 'Sam Super' }],
  ['users', 's1', { roles: ['client'], status: 'suspended', name: 'Sus Pended' }],
  ['users', 'ss1', { roles: ['superadmin'], status: 'suspended', name: 'Sus Super' }],
];

const VALID = {
  enabled: true,
  title: 'Welcome to Swaraj Agrotech',
  body: 'We help farmers buy good inputs.\nWatch the short video to see how.',
  video: { url: 'https://example.com/welcome.mp4', posterUrl: 'https://example.com/cover.jpg' },
  buttonLabel: 'Get started',
};
const DISPLAY = { title: VALID.title, body: VALID.body, video: VALID.video, buttonLabel: VALID.buttonLabel };

type Res = { status: number; headers: Headers; body: Record<string, unknown> | null };
async function read(res: Response): Promise<Res> {
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}
const auth = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));

const adminGet = (token = 'super_token') => AdminGET(new Request('http://localhost/api/admin/intro', { headers: auth(token) })).then(read);
const adminPost = (body: unknown, token = 'super_token') =>
  AdminPOST(
    new Request('http://localhost/api/admin/intro', {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  ).then(read);
const me = (token = 'client_token') => MeGET(new Request('http://localhost/api/me/intro', { headers: auth(token) })).then(read);
const seen = (token = 'client_token') => SeenPOST(new Request('http://localhost/api/me/intro-seen', { method: 'POST', headers: auth(token) })).then(read);

async function usersSnapshot() {
  const snap = await db.collection('users').get();
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}

beforeEach(async () => {
  await reseed(db, ['users', 'settings', 'introSeen'], USERS);
});

describe('/api/admin/intro — superadmin editing', () => {
  it('GET is null before anything is saved', async () => {
    const { status, body } = await adminGet();
    expect(status).toBe(200);
    expect(body).toEqual({ content: null });
  });

  it('POST stores { enabled, title, body, video, buttonLabel, updatedAt } — no updatedBy or uid — and GET returns it', async () => {
    const { status, body } = await adminPost(VALID);
    expect(status).toBe(200);
    expect(body?.content).toEqual(VALID);

    const stored = (await db.collection('settings').doc('intro').get()).data()!;
    expect(Object.keys(stored).sort()).toEqual(['body', 'buttonLabel', 'enabled', 'title', 'updatedAt', 'video']);
    expect(stored.updatedAt).toBeInstanceOf(Timestamp);
    const json = JSON.stringify(stored);
    for (const needle of ['updatedBy', 'sa1', 'uid']) expect(json, needle).not.toContain(needle);

    const got = await adminGet();
    const content = got.body?.content as Record<string, unknown>;
    expect({ ...content, updatedAt: undefined }).toEqual({ ...VALID, updatedAt: undefined });
    expect(typeof content.updatedAt).toBe('string');
  });

  it('stores trimmed text, no video as null, and drops an empty cover', async () => {
    await adminPost({ enabled: false, title: '  Hi  ', body: '  ', video: null, buttonLabel: '  Start  ' });
    const stored = (await db.collection('settings').doc('intro').get()).data()!;
    expect(stored).toMatchObject({ title: 'Hi', body: '', video: null, buttonLabel: 'Start' });
    await adminPost({ ...VALID, video: { url: 'https://example.com/a.mp4', posterUrl: ' ' } });
    expect((await db.collection('settings').doc('intro').get()).data()!.video).toEqual({ url: 'https://example.com/a.mp4' });
  });

  it('admin, admin+client, client, suspended superadmin and no token are refused', async () => {
    for (const token of ['admin_token', 'both_token', 'client_token', 'suspended_super_token']) {
      expect((await adminGet(token)).status, token).toBe(403);
      expect((await adminPost(VALID, token)).status, token).toBe(403);
    }
    expect((await adminPost(VALID, '')).status).toBe(401);
    expect((await db.collection('settings').doc('intro').get()).exists).toBe(false);
  });

  it('invalid content is 400 with field errors, and nothing is written', async () => {
    const { status, body } = await adminPost({
      enabled: 'yes',
      title: 'x'.repeat(81),
      body: 'y'.repeat(601),
      video: { url: 'http://example.com/a.mp4', posterUrl: 'javascript:alert(1)' },
      buttonLabel: 'x'.repeat(25),
    });
    expect(status).toBe(400);
    expect(body?.code).toBe('INVALID_INTRO');
    expect(body?.fieldErrors).toEqual({
      enabled: 'enabled must be true or false.',
      title: 'Shorten this to 80 characters.',
      body: 'Shorten this to 600 characters.',
      'video.url': 'Use a video link that starts with https://.',
      'video.posterUrl': 'Use an image link that starts with https://.',
      buttonLabel: 'Shorten this to 24 characters.',
    });
    expect((await db.collection('settings').doc('intro').get()).exists).toBe(false);
  });

  it('a YouTube page link is refused with the §2A message; a data: URL too', async () => {
    expect((await adminPost({ ...VALID, video: { url: 'https://www.youtube.com/watch?v=abc' } })).body?.fieldErrors).toEqual({
      'video.url': 'This link is a web page, not a video file. Paste a link that ends in .mp4 or .webm.',
    });
    expect((await adminPost({ ...VALID, video: { url: 'data:video/mp4;base64,AAAA' } })).body?.fieldErrors).toEqual({
      'video.url': 'Use a video link that starts with https://.',
    });
  });

  it('an old slide-shaped document reads as null for the editor', async () => {
    await db.collection('settings').doc('intro').set({ enabled: true, buttonLabel: 'Go', slides: [{ title: 'Old', body: 'Slide' }] });
    expect((await adminGet()).body).toEqual({ content: null });
  });
});

describe('/api/me/intro — who sees it', () => {
  it('a client who has not seen an enabled intro gets show: true and the content; private, no-store', async () => {
    await adminPost(VALID);
    const { status, body, headers } = await me();
    expect(status).toBe(200);
    expect(body).toEqual({ show: true, content: DISPLAY });
    expect(headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('an intro without a video is shown with video: null', async () => {
    await adminPost({ ...VALID, video: null });
    expect((await me()).body).toEqual({ show: true, content: { ...DISPLAY, video: null } });
  });

  it('an admin who is also a client sees it', async () => {
    await adminPost(VALID);
    expect((await me('both_token')).body?.show).toBe(true);
  });

  it('an admin-only account gets show: false and no content', async () => {
    await adminPost(VALID);
    expect((await me('admin_token')).body).toEqual({ show: false, content: null });
    expect((await me('super_token')).body).toEqual({ show: false, content: null });
  });

  it('a missing settings/intro gives show: false', async () => {
    expect((await me()).body).toEqual({ show: false, content: null });
  });

  it('a disabled intro is never shown', async () => {
    await adminPost({ ...VALID, enabled: false });
    expect((await me()).body).toEqual({ show: false, content: null });
  });

  it('an invalid stored intro, including the old slide shape, is not shown', async () => {
    await db.collection('settings').doc('intro').set({ enabled: true, buttonLabel: 'Go', slides: [{ title: 'Old', body: 'Slide' }] });
    expect((await me()).body).toEqual({ show: false, content: null });
    await db.collection('settings').doc('intro').set({ ...VALID, video: { url: 'https://youtu.be/abc' } });
    expect((await me()).body).toEqual({ show: false, content: null });
  });

  it('suspended callers and no token are refused', async () => {
    await adminPost(VALID);
    expect((await me('suspended_token')).status).toBe(403);
    expect((await me('')).status).toBe(401);
  });
});

describe('/api/me/intro-seen — once per member, ever', () => {
  it('writes only the caller’s introSeen doc, and a second call changes nothing', async () => {
    const first = await seen();
    expect(first.status).toBe(204);
    const all = await db.collection('introSeen').get();
    expect(all.docs.map((d) => d.id)).toEqual(['c1']);
    expect(Object.keys(all.docs[0].data())).toEqual(['seenAt']);
    const seenAt = (all.docs[0].data().seenAt as Timestamp).toMillis();

    expect((await seen()).status).toBe(204);
    const again = (await db.collection('introSeen').doc('c1').get()).data()!;
    expect((again.seenAt as Timestamp).toMillis()).toBe(seenAt);
  });

  it('no user document is written', async () => {
    await adminPost(VALID);
    const before = await usersSnapshot();
    await me();
    await seen();
    await me();
    expect(await usersSnapshot()).toEqual(before);
  });

  it('after seen it never shows again, even after the superadmin edits it; a client who has not seen it gets the new content', async () => {
    await adminPost(VALID);
    expect((await me()).body?.show).toBe(true);
    await seen();
    expect((await me()).body).toEqual({ show: false, content: null });

    const edited = { ...VALID, title: 'New welcome', body: 'Fresh text.', video: { url: 'https://example.com/new.webm' }, buttonLabel: 'Let’s go' };
    expect((await adminPost(edited)).status).toBe(200);
    expect((await me()).body).toEqual({ show: false, content: null });
    expect((await me('client2_token')).body).toEqual({
      show: true,
      content: { title: edited.title, body: edited.body, video: edited.video, buttonLabel: edited.buttonLabel },
    });
  });

  it('turning it off and on again does not reset who has seen it', async () => {
    await adminPost(VALID);
    await seen();
    await adminPost({ ...VALID, enabled: false });
    await adminPost(VALID);
    expect((await me()).body?.show).toBe(false);
    expect((await me('client2_token')).body?.show).toBe(true);
  });

  it('an admin-only caller is refused (403) and nothing is written; suspended is refused; no token is 401', async () => {
    expect((await seen('admin_token')).status).toBe(403);
    expect((await seen('super_token')).status).toBe(403);
    expect((await seen('suspended_token')).status).toBe(403);
    expect((await seen('')).status).toBe(401);
    expect((await db.collection('introSeen').get()).empty).toBe(true);
  });
});
