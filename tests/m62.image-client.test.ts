import { describe, it, expect } from 'vitest';
import { checkImageFile, chooseOutputType, decodeOptions, needsOpaqueBackground, resizeTarget } from '@/lib/uploads/image-client';
import { MAX_INPUT_BYTES } from '@/lib/uploads/limits';

/**
 * M6.2 CR-1 — the browser-side image rules (plan §2, §6): the file check, the
 * resize target and the output type. Pure; `resizeImage` (Canvas) is browser-only
 * and not tested here.
 */

const MB = 1024 * 1024;
const file = (name: string, type: string, size = MB) => ({ name, type, size });

describe('checkImageFile — type', () => {
  it('accepts JPEG, PNG and WebP by MIME type', () => {
    expect(checkImageFile(file('a.jpg', 'image/jpeg'))).toEqual({ ok: true });
    expect(checkImageFile(file('a.png', 'image/png'))).toEqual({ ok: true });
    expect(checkImageFile(file('a.webp', 'image/webp'))).toEqual({ ok: true });
  });

  it('is case-insensitive on the type and the extension', () => {
    expect(checkImageFile(file('PHOTO.JPG', 'IMAGE/JPEG'))).toEqual({ ok: true });
    expect(checkImageFile(file('photo.JPEG', ''))).toEqual({ ok: true });
  });

  it('falls back to the extension only when the browser reports no type', () => {
    expect(checkImageFile(file('a.webp', ''))).toEqual({ ok: true });
    expect(checkImageFile(file('a.png', ''))).toEqual({ ok: true });
    expect(checkImageFile(file('a.gif', ''))).toEqual({ ok: false, reason: 'wrong_type' });
    expect(checkImageFile(file('noextension', ''))).toEqual({ ok: false, reason: 'wrong_type' });
  });

  it('refuses other types, whatever the extension says', () => {
    expect(checkImageFile(file('a.gif', 'image/gif'))).toEqual({ ok: false, reason: 'wrong_type' });
    expect(checkImageFile(file('a.svg', 'image/svg+xml'))).toEqual({ ok: false, reason: 'wrong_type' });
    expect(checkImageFile(file('notes.jpg', 'text/plain'))).toEqual({ ok: false, reason: 'wrong_type' });
    expect(checkImageFile(file('a.pdf', 'application/pdf'))).toEqual({ ok: false, reason: 'wrong_type' });
  });

  it('gives HEIC and HEIF their own reason, by type or by extension', () => {
    expect(checkImageFile(file('IMG_1.HEIC', 'image/heic'))).toEqual({ ok: false, reason: 'heic' });
    expect(checkImageFile(file('IMG_1.heif', 'image/heif'))).toEqual({ ok: false, reason: 'heic' });
    expect(checkImageFile(file('IMG_1.heic', ''))).toEqual({ ok: false, reason: 'heic' });
  });
});

describe('checkImageFile — the 20 MB input limit', () => {
  it('accepts exactly 20 MB and refuses one byte more', () => {
    expect(MAX_INPUT_BYTES).toBe(20 * MB);
    expect(checkImageFile(file('a.jpg', 'image/jpeg', 20 * MB))).toEqual({ ok: true });
    expect(checkImageFile(file('a.jpg', 'image/jpeg', 20 * MB + 1))).toEqual({ ok: false, reason: 'too_large' });
  });

  it('checks the type before the size', () => {
    expect(checkImageFile(file('a.gif', 'image/gif', 50 * MB))).toEqual({ ok: false, reason: 'wrong_type' });
    expect(checkImageFile(file('a.heic', 'image/heic', 50 * MB))).toEqual({ ok: false, reason: 'heic' });
  });
});

describe('resizeTarget', () => {
  it('scales a landscape photo to 1200 on the long side, keeping the aspect', () => {
    expect(resizeTarget(4000, 3000)).toEqual({ width: 1200, height: 900 });
    expect(resizeTarget(4032, 2268)).toEqual({ width: 1200, height: 675 });
  });

  it('scales a portrait photo by its height', () => {
    expect(resizeTarget(3000, 4000)).toEqual({ width: 900, height: 1200 });
    expect(resizeTarget(1080, 1920)).toEqual({ width: 675, height: 1200 });
  });

  it('scales a square photo', () => {
    expect(resizeTarget(2400, 2400)).toEqual({ width: 1200, height: 1200 });
  });

  it('never upscales an image already within the limit', () => {
    expect(resizeTarget(800, 600)).toEqual({ width: 800, height: 600 });
    expect(resizeTarget(1200, 1200)).toEqual({ width: 1200, height: 1200 });
    expect(resizeTarget(1, 1)).toEqual({ width: 1, height: 1 });
  });

  it('never returns a side below 1, even for an extreme panorama', () => {
    expect(resizeTarget(100000, 10)).toEqual({ width: 1200, height: 1 });
  });

  it('takes another maximum when given one', () => {
    expect(resizeTarget(1000, 500, 400)).toEqual({ width: 400, height: 200 });
  });

  it('refuses non-positive dimensions', () => {
    expect(() => resizeTarget(0, 100)).toThrow(RangeError);
    expect(() => resizeTarget(100, -1)).toThrow(RangeError);
    expect(() => resizeTarget(Number.NaN, 100)).toThrow(RangeError);
  });
});

describe('chooseOutputType', () => {
  it('is WebP when the browser can encode it, JPEG otherwise', () => {
    expect(chooseOutputType(true)).toBe('image/webp');
    expect(chooseOutputType(false)).toBe('image/jpeg');
  });
});

describe('decodeOptions (C4)', () => {
  it('honours the EXIF orientation, so phone photos keep their rotation', () => {
    expect(decodeOptions()).toEqual({ imageOrientation: 'from-image' });
  });
});

describe('needsOpaqueBackground (C4)', () => {
  it('is true for JPEG only: transparent areas would turn black; WebP keeps transparency', () => {
    expect(needsOpaqueBackground('image/jpeg')).toBe(true);
    expect(needsOpaqueBackground('image/webp')).toBe(false);
    expect(needsOpaqueBackground('image/png')).toBe(false);
  });

  it('is true exactly when the output falls back to JPEG', () => {
    expect(needsOpaqueBackground(chooseOutputType(false))).toBe(true);
    expect(needsOpaqueBackground(chooseOutputType(true))).toBe(false);
  });
});
