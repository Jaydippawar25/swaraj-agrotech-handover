import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * M6.2 CR-1 — `storage.rules` (plan §2, SI-19): no client, signed in or not,
 * can read, list, write, update or delete anything in Storage. Images are
 * written only by the server (Admin SDK) and served through download-token URLs.
 * Runs on the Storage emulator started by `npm test`.
 */

const PROJECT = 'demo-m62-storage-rules';
const PATH = 'products/2026-10/00000000-0000-4000-8000-000000000000.jpg';
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    storage: {
      rules: readFileSync(resolve(__dirname, '../storage.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  });
}, 60_000);

beforeEach(async () => {
  await testEnv.clearStorage();
  // An existing object, written with the rules bypassed as the server would.
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context.storage().ref(PATH).put(BYTES, { contentType: 'image/jpeg' });
  });
}, 60_000);

afterAll(async () => {
  await testEnv.cleanup();
});

const CALLERS = ['signed out', 'a client', 'an admin-claim token', 'a superadmin-claim token'] as const;

function contextFor(caller: (typeof CALLERS)[number]) {
  switch (caller) {
    case 'signed out':
      return testEnv.unauthenticatedContext();
    case 'a client':
      return testEnv.authenticatedContext('c1');
    case 'an admin-claim token':
      return testEnv.authenticatedContext('a1', { admin: true });
    case 'a superadmin-claim token':
      return testEnv.authenticatedContext('sa1', { superadmin: true, roles: ['superadmin'] });
  }
}

describe('storage.rules — every client read and write is denied', () => {
  it('the object exists (control: the rules, not a missing file, refuse the reads below)', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await assertSucceeds(context.storage().ref(PATH).getMetadata());
    });
  });

  for (const caller of CALLERS) {
    it(`reads are denied: download URL, metadata, list (${caller})`, async () => {
      const storage = contextFor(caller).storage();
      await assertFails(storage.ref(PATH).getDownloadURL());
      await assertFails(storage.ref(PATH).getMetadata());
      await assertFails(storage.ref('products').listAll());
    });

    it(`writes are denied: create, overwrite, metadata update, delete (${caller})`, async () => {
      const storage = contextFor(caller).storage();
      // put() returns an UploadTask, a thenable rather than a Promise; .then() makes it one.
      await assertFails(storage.ref('products/2026-10/new.jpg').put(BYTES, { contentType: 'image/jpeg' }).then());
      await assertFails(storage.ref('intros/2026-10/new.png').putString('x').then());
      await assertFails(storage.ref(PATH).put(BYTES, { contentType: 'image/jpeg' }).then());
      await assertFails(storage.ref(PATH).updateMetadata({ contentType: 'image/png' }));
      await assertFails(storage.ref(PATH).delete());
    });
  }
});

/**
 * M6.2 C6b (plan §2A): the intro-video create rule. These cases need no
 * Firestore lookup — reads, metadata updates and deletes match no allow rule;
 * an overwrite fails `resource == null` and a signed-out create fails
 * `request.auth != null`, both checked before the lookup (D37). The
 * cases that depend on the caller's user document (an active superadmin may
 * create; everyone else may not) are in `tests/storage.rules.xservice.test.ts`,
 * which runs in its own Vitest pass (D35).
 */
const VIDEO = 'intros/videos/00000000-0000-4000-8000-000000000000.mp4';
const MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);

describe('storage.rules — intro videos, without a Firestore lookup', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.storage().ref(VIDEO).put(MP4, { contentType: 'video/mp4' });
    });
  }, 60_000);

  it('a signed-out create is denied, even with a valid name, type and size', async () => {
    const storage = testEnv.unauthenticatedContext().storage();
    await assertFails(storage.ref('intros/videos/11111111-1111-4111-8111-111111111111.mp4').put(MP4, { contentType: 'video/mp4' }).then());
  });

  for (const caller of CALLERS) {
    it(`an existing video can't be read, listed, overwritten, re-described or deleted (${caller})`, async () => {
      const storage = contextFor(caller).storage();
      await assertFails(storage.ref(VIDEO).getDownloadURL());
      await assertFails(storage.ref(VIDEO).getMetadata());
      await assertFails(storage.ref('intros/videos').listAll());
      await assertFails(storage.ref(VIDEO).put(MP4, { contentType: 'video/mp4' }).then());
      await assertFails(storage.ref(VIDEO).updateMetadata({ contentType: 'video/webm' }));
      await assertFails(storage.ref(VIDEO).delete());
    });
  }
});
