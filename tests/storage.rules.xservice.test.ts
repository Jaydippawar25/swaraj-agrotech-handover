import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { describe, it, beforeAll, afterAll } from 'vitest';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * M6.2 C6b (plan §2A, SI-19 amended) — the intro-video create rule's
 * cross-service part: `firestore.get(users/{uid})` must show an active
 * superadmin.
 *
 * Runs in its own Vitest pass, after everything else (D35; `npm run test:rules`).
 * The Storage emulator resolves `firestore.get` in the emulator's own project —
 * `demo-swaraj-agrotech`, the `.firebaserc` default — whatever project a test
 * names, and `firestore.rules.test.ts` and `m51b.fixtures.test.ts` clear and
 * audit that project in parallel in the main pass. So this file:
 * - seeds its users in `demo-swaraj-agrotech` under ids no other suite uses;
 * - loads no Firestore rules (it writes with rules disabled);
 * - deletes every document and object it created when it finishes, pass or fail.
 */

const PROJECT = 'demo-swaraj-agrotech';
const PREFIX = 'm62xs-';
const USERS: Record<string, Record<string, unknown>> = {
  [`${PREFIX}super`]: { roles: ['superadmin'], status: 'active' },
  [`${PREFIX}super-client`]: { roles: ['superadmin', 'client'], status: 'active' },
  [`${PREFIX}suspended-super`]: { roles: ['superadmin'], status: 'suspended' },
  [`${PREFIX}admin`]: { roles: ['admin'], status: 'active' },
  [`${PREFIX}client`]: { roles: ['client'], status: 'active' },
};
const MB = 1024 * 1024;

let env: RulesTestEnvironment;
let n = 0;
/** A fresh valid name for each attempt, so creates never collide. */
const videoPath = (ext = 'mp4') => `intros/videos/00000000-0000-4000-8000-${String(++n).padStart(12, '0')}.${ext}`;
const MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

const as = (uid: string) => env.authenticatedContext(`${PREFIX}${uid}`).storage();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    storage: { rules: readFileSync(resolve(__dirname, '../storage.rules'), 'utf8'), host: '127.0.0.1', port: 9199 },
    firestore: { host: '127.0.0.1', port: 8080 },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    for (const [uid, data] of Object.entries(USERS)) await setDoc(doc(context.firestore(), 'users', uid), data);
  });
}, 60_000);

afterAll(async () => {
  try {
    await env.withSecurityRulesDisabled(async (context) => {
      for (const uid of Object.keys(USERS)) await deleteDoc(doc(context.firestore(), 'users', uid));
    });
    await env.clearStorage();
  } finally {
    await env.cleanup();
  }
}, 60_000);

describe('storage.rules — intro videos, with the Firestore lookup', () => {
  it('an active superadmin may create a valid MP4 or WebM under intros/videos/', async () => {
    await assertSucceeds(as('super').ref(videoPath('mp4')).put(MP4, { contentType: 'video/mp4' }).then());
    await assertSucceeds(as('super').ref(videoPath('webm')).put(MP4, { contentType: 'video/webm' }).then());
    await assertSucceeds(as('super-client').ref(videoPath()).put(MP4, { contentType: 'video/mp4' }).then());
  });

  it('a suspended superadmin, an admin, a client and an unknown user may not', async () => {
    for (const uid of ['suspended-super', 'admin', 'client', 'nobody']) {
      await assertFails(as(uid).ref(videoPath()).put(MP4, { contentType: 'video/mp4' }).then());
    }
  });

  it('only video/mp4 or video/webm', async () => {
    for (const contentType of ['video/quicktime', 'image/png', 'application/octet-stream', 'text/plain']) {
      await assertFails(as('super').ref(videoPath()).put(MP4, { contentType }).then());
    }
  });

  it('at most 50 MB', async () => {
    await assertFails(as('super').ref(videoPath()).put(new Uint8Array(50 * MB + 1), { contentType: 'video/mp4' }).then());
  }, 120_000);

  it('only a {uuid}.mp4|webm name directly under intros/videos/', async () => {
    for (const path of [
      'intros/videos/welcome.mp4',
      'intros/videos/00000000-0000-4000-8000-000000000999.mov',
      'intros/videos/00000000-0000-4000-8000-000000000999.MP4',
      'intros/videos/00000000-0000-4000-8000-00000000099A.mp4',
      'intros/videos/sub/00000000-0000-4000-8000-000000000999.mp4',
      'intros/00000000-0000-4000-8000-000000000999.mp4',
      'products/2026-10/00000000-0000-4000-8000-000000000999.mp4',
    ]) {
      await assertFails(as('super').ref(path).put(MP4, { contentType: 'video/mp4' }).then());
    }
  });

  it('even an active superadmin may not read, overwrite, re-describe or delete a video', async () => {
    const path = videoPath();
    await assertSucceeds(as('super').ref(path).put(MP4, { contentType: 'video/mp4' }).then());
    const ref = as('super').ref(path);
    await assertFails(ref.getDownloadURL());
    await assertFails(ref.getMetadata());
    await assertFails(as('super').ref('intros/videos').listAll());
    await assertFails(ref.put(MP4, { contentType: 'video/mp4' }).then());
    await assertFails(ref.updateMetadata({ contentType: 'video/webm' }));
    await assertFails(ref.delete());
  });
});
