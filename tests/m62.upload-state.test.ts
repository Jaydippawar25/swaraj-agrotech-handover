import { describe, it, expect } from 'vitest';
import {
  IDLE,
  PREPARING_DELAY_MS,
  UPLOAD_ERROR_MESSAGE,
  canRetry,
  cleanupAfterSave,
  isBusy,
  isUploadedImageUrl,
  progressAnnouncement,
  responseOutcome,
  switchesToUrlView,
  uploadReducer,
  type UploadEvent,
  type UploadState,
} from '@/lib/uploads/upload-state';

/**
 * M6.2 CR-1 — the image field's upload state machine and the save clean-up
 * rule (UX spec §2.2.2, §2.2.3, §6; plan §2). Pure.
 */

const run = (events: UploadEvent[], from: UploadState = IDLE) => events.reduce(uploadReducer, from);
const uploading = (progress = 0): UploadState => ({ status: 'uploading', progress });

describe('uploadReducer — the happy path', () => {
  it('idle → checking → preparing → uploading → done', () => {
    expect(run([{ type: 'choose' }])).toEqual({ status: 'checking' });
    expect(run([{ type: 'choose' }, { type: 'check_passed' }])).toEqual({ status: 'preparing' });
    expect(run([{ type: 'choose' }, { type: 'check_passed' }, { type: 'prepared' }])).toEqual(uploading(0));
    expect(
      run([
        { type: 'choose' },
        { type: 'check_passed' },
        { type: 'prepared' },
        { type: 'progress', loaded: 50, total: 100 },
        { type: 'response', status: 201, body: { url: 'https://x/y.jpg' } },
      ])
    ).toEqual({ status: 'done', url: 'https://x/y.jpg' });
  });

  it('progress is a whole percent, never goes backwards, and ignores an unknown total', () => {
    expect(uploadReducer(uploading(), { type: 'progress', loaded: 1, total: 3 })).toEqual(uploading(33));
    expect(uploadReducer(uploading(60), { type: 'progress', loaded: 10, total: 100 })).toEqual(uploading(60));
    expect(uploadReducer(uploading(10), { type: 'progress', loaded: 200, total: 100 })).toEqual(uploading(100));
    expect(uploadReducer(uploading(10), { type: 'progress', loaded: 5, total: 0 })).toEqual(uploading(10));
  });

  it('a new choice restarts from any state', () => {
    for (const state of [IDLE, uploading(40), { status: 'error', reason: 'too_large' } as UploadState, { status: 'cancelled' } as UploadState]) {
      expect(uploadReducer(state, { type: 'choose' })).toEqual({ status: 'checking' });
    }
  });

  it('reset returns to idle', () => {
    expect(uploadReducer(uploading(50), { type: 'reset' })).toEqual(IDLE);
  });
});

describe('uploadReducer — failures and cancel', () => {
  it('a failed check is an error with its reason', () => {
    for (const reason of ['too_large', 'wrong_type', 'heic'] as const) {
      expect(run([{ type: 'choose' }, { type: 'check_failed', reason }])).toEqual({ status: 'error', reason });
    }
  });

  it('a failed resize is heic (cannot decode) or refused (still too large)', () => {
    const preparing: UploadState = { status: 'preparing' };
    expect(uploadReducer(preparing, { type: 'prepare_failed', reason: 'heic' })).toEqual({ status: 'error', reason: 'heic' });
    expect(uploadReducer(preparing, { type: 'prepare_failed', reason: 'refused' })).toEqual({ status: 'error', reason: 'refused' });
  });

  it('a network error while uploading is upload_failed', () => {
    expect(uploadReducer(uploading(20), { type: 'network_error' })).toEqual({ status: 'error', reason: 'upload_failed' });
  });

  it('being signed out while busy is session_ended', () => {
    expect(uploadReducer({ status: 'preparing' }, { type: 'signed_out' })).toEqual({ status: 'error', reason: 'session_ended' });
  });

  it('cancel works only while busy, and late events after it change nothing', () => {
    const cancelled = uploadReducer(uploading(30), { type: 'cancel' });
    expect(cancelled).toEqual({ status: 'cancelled' });
    expect(uploadReducer({ status: 'preparing' }, { type: 'cancel' })).toEqual({ status: 'cancelled' });
    expect(uploadReducer(IDLE, { type: 'cancel' })).toEqual(IDLE);
    for (const late of [
      { type: 'progress', loaded: 90, total: 100 },
      { type: 'response', status: 201, body: { url: 'https://x/late.jpg' } },
      { type: 'network_error' },
      { type: 'prepared' },
    ] as UploadEvent[]) {
      expect(uploadReducer(cancelled, late)).toEqual(cancelled);
    }
  });

  it('events out of order are ignored', () => {
    expect(uploadReducer(IDLE, { type: 'prepared' })).toEqual(IDLE);
    expect(uploadReducer(IDLE, { type: 'response', status: 201, body: { url: 'u' } })).toEqual(IDLE);
    expect(uploadReducer({ status: 'checking' }, { type: 'prepared' })).toEqual({ status: 'checking' });
  });

  it('isBusy is true only for checking, preparing and uploading', () => {
    expect(isBusy({ status: 'checking' })).toBe(true);
    expect(isBusy({ status: 'preparing' })).toBe(true);
    expect(isBusy(uploading(5))).toBe(true);
    for (const s of [IDLE, { status: 'done', url: 'u' }, { status: 'error', reason: 'refused' }, { status: 'cancelled' }] as UploadState[]) {
      expect(isBusy(s)).toBe(false);
    }
  });
});

describe('responseOutcome — server codes in both shapes (D2) and HTTP statuses', () => {
  it('201 with a url is done; 201 without one is a failure', () => {
    expect(responseOutcome(201, { url: 'https://x/a.webp' })).toEqual({ status: 'done', url: 'https://x/a.webp' });
    expect(responseOutcome(201, {})).toEqual({ status: 'error', reason: 'upload_failed' });
    expect(responseOutcome(201, null)).toEqual({ status: 'error', reason: 'upload_failed' });
  });

  it("reads the code from `error` (this route's shape)", () => {
    expect(responseOutcome(503, { error: 'upload_not_enabled', message: '…' })).toEqual({ status: 'error', reason: 'not_enabled' });
    expect(responseOutcome(400, { error: 'bad_image_type' })).toEqual({ status: 'error', reason: 'refused' });
    expect(responseOutcome(413, { error: 'image_too_large' })).toEqual({ status: 'error', reason: 'refused' });
    expect(responseOutcome(403, { error: 'forbidden' })).toEqual({ status: 'error', reason: 'session_ended' });
    expect(responseOutcome(500, { error: 'storage_not_configured' })).toEqual({ status: 'error', reason: 'upload_failed' });
  });

  it("then from `code` (loadCaller's shape)", () => {
    expect(responseOutcome(403, { error: 'Account suspended', code: 'ACCOUNT_SUSPENDED' })).toEqual({ status: 'error', reason: 'session_ended' });
    expect(responseOutcome(403, { error: 'Forbidden', code: 'NO_PROFILE' })).toEqual({ status: 'error', reason: 'session_ended' });
  });

  it('without a known code, the status decides', () => {
    expect(responseOutcome(401, { error: 'Unauthorized' })).toEqual({ status: 'error', reason: 'session_ended' });
    expect(responseOutcome(413, null)).toEqual({ status: 'error', reason: 'refused' });
    expect(responseOutcome(400, 'not json')).toEqual({ status: 'error', reason: 'refused' });
    expect(responseOutcome(500, null)).toEqual({ status: 'error', reason: 'upload_failed' });
    expect(responseOutcome(0, null)).toEqual({ status: 'error', reason: 'upload_failed' });
  });

  it('a 503 without upload_not_enabled (a server outage) is a failed upload, not the URL switch', () => {
    expect(responseOutcome(503, null)).toEqual({ status: 'error', reason: 'upload_failed' });
  });
});

describe('messages, retry and the URL switch', () => {
  it('uses the exact copy from the UX spec (§2.2.3, §7)', () => {
    expect(UPLOAD_ERROR_MESSAGE).toEqual({
      too_large: 'This photo is over 20 MB. Choose a smaller one.',
      wrong_type: 'Use a JPG, PNG or WebP photo.',
      heic: "This photo's format can't be opened here. Use a JPG or PNG photo.",
      upload_failed: 'Upload failed. Check your connection and try again.',
      refused: "This file isn't a usable photo. Try a different one.",
      not_enabled: "Photo upload isn't available yet. Paste an image URL instead.",
      session_ended: 'Your session has ended. Sign in again to upload photos.',
    });
  });

  it('only a failed upload offers Try again; only not_enabled switches to the URL view', () => {
    for (const reason of Object.keys(UPLOAD_ERROR_MESSAGE) as Array<keyof typeof UPLOAD_ERROR_MESSAGE>) {
      expect(canRetry(reason), reason).toBe(reason === 'upload_failed');
      expect(switchesToUrlView(reason), reason).toBe(reason === 'not_enabled');
    }
  });

  it('"Preparing photo…" waits 150 ms', () => {
    expect(PREPARING_DELAY_MS).toBe(150);
  });
});

describe('progressAnnouncement — quarter steps only', () => {
  it('announces 25, 50 and 75, and nothing else', () => {
    const said = (p: number) => progressAnnouncement(uploading(p));
    expect(said(0)).toBe('');
    expect(said(24)).toBe('');
    expect(said(25)).toBe('Uploading photo, 25%');
    expect(said(49)).toBe('Uploading photo, 25%');
    expect(said(50)).toBe('Uploading photo, 50%');
    expect(said(99)).toBe('Uploading photo, 75%');
    expect(said(100)).toBe('');
    expect(progressAnnouncement(IDLE)).toBe('');
  });
});

describe('isUploadedImageUrl', () => {
  it('recognises our download URLs for products/ and intros/, on the emulator and the real service', () => {
    expect(isUploadedImageUrl('https://firebasestorage.googleapis.com/v0/b/p.firebasestorage.app/o/products%2F2026-10%2Fa.webp?alt=media&token=t')).toBe(true);
    expect(isUploadedImageUrl('http://127.0.0.1:9199/v0/b/demo.appspot.com/o/intros%2F2026-10%2Fa.jpg?alt=media&token=t')).toBe(true);
  });

  it('does not recognise pasted links', () => {
    expect(isUploadedImageUrl('https://example.com/products/a.jpg')).toBe(false);
    expect(isUploadedImageUrl('')).toBe(false);
  });
});

describe('cleanupAfterSave', () => {
  const ORIGINAL = 'https://firebasestorage.googleapis.com/v0/b/p/o/products%2F2026-10%2Fold.webp?alt=media&token=t';
  const NEW = 'https://firebasestorage.googleapis.com/v0/b/p/o/products%2F2026-10%2Fnew.webp?alt=media&token=u';

  it('returns the original when it was replaced or removed, with uploads on', () => {
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: ORIGINAL, savedUrl: NEW })).toBe(ORIGINAL);
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: ORIGINAL, savedUrl: '' })).toBe(ORIGINAL);
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: ORIGINAL, savedUrl: 'https://example.com/pasted.jpg' })).toBe(ORIGINAL);
  });

  it('is null with uploads off, whatever changed', () => {
    expect(cleanupAfterSave({ uploadsEnabled: false, originalUrl: ORIGINAL, savedUrl: NEW })).toBeNull();
    expect(cleanupAfterSave({ uploadsEnabled: false, originalUrl: ORIGINAL, savedUrl: '' })).toBeNull();
  });

  it('is null when nothing changed (spaces ignored) or the original was empty', () => {
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: ORIGINAL, savedUrl: ORIGINAL })).toBeNull();
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: ` ${ORIGINAL} `, savedUrl: ORIGINAL })).toBeNull();
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: '', savedUrl: NEW })).toBeNull();
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: '   ', savedUrl: NEW })).toBeNull();
  });

  it('leaves the ours-and-unreferenced decision to the server: a pasted original is still offered', () => {
    expect(cleanupAfterSave({ uploadsEnabled: true, originalUrl: 'https://example.com/a.jpg', savedUrl: NEW })).toBe('https://example.com/a.jpg');
  });
});
