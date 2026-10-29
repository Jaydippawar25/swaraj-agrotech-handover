import { describe, it, expect } from 'vitest';
import {
  DEFAULT_INTRO_CONTENT,
  INTRO_LIMITS,
  canOpenIntro,
  charCount,
  isAllowedImageUrl,
  isVideoPageLink,
  shouldAutoplay,
  validateIntroContent,
  videoUrlError,
} from '@/lib/intro/content';

/**
 * M6.2 CR-3 — the intro content rules (plan §2A, Rev 6: one screen with a
 * video), the "free moment" predicate (UX §2.5.1) and the autoplay rule. Pure.
 */

const PAGE = 'This link is a web page, not a video file. Paste a link that ends in .mp4 or .webm.';
const VIDEO_URL = 'Use a video link that starts with https://.';
const IMAGE_URL = 'Use an image link that starts with https://.';

const content = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  title: 'Welcome',
  body: 'Hello.',
  video: { url: 'https://example.com/welcome.mp4' },
  buttonLabel: 'Go',
  ...over,
});
const errorsOf = (input: unknown) => {
  const result = validateIntroContent(input);
  return result.ok ? {} : result.fieldErrors;
};

describe('limits, at and over the edge', () => {
  it('title 80, body 600 and button label 24 pass; one more fails with the copy-table message', () => {
    expect(validateIntroContent(content({ title: 't'.repeat(80), body: 'x'.repeat(600), buttonLabel: 'b'.repeat(24) })).ok).toBe(true);
    expect(errorsOf(content({ title: 't'.repeat(81) }))).toEqual({ title: 'Shorten this to 80 characters.' });
    expect(errorsOf(content({ body: 'x'.repeat(601) }))).toEqual({ body: 'Shorten this to 600 characters.' });
    expect(errorsOf(content({ buttonLabel: 'b'.repeat(25) }))).toEqual({ buttonLabel: 'Shorten this to 24 characters.' });
  });

  it('counts characters as code points, so an emoji is one', () => {
    expect(charCount('👋'.repeat(24))).toBe(24);
    expect(validateIntroContent(content({ buttonLabel: '👋'.repeat(24) })).ok).toBe(true);
  });

  it('the text is optional (0–600)', () => {
    expect(validateIntroContent(content({ body: '' })).ok).toBe(true);
    expect(validateIntroContent(content({ body: undefined })).ok).toBe(true);
  });
});

describe('trimming and empty fields', () => {
  it('trims every text before checking and in the cleaned value; inner line breaks are kept', () => {
    const result = validateIntroContent(
      content({ title: '  Hi ', body: '\n line 1\nline 2 \n', buttonLabel: '  Go  ', video: { url: '  https://example.com/a.mp4  ', posterUrl: '  https://example.com/c.jpg ' } })
    );
    expect(result).toEqual({
      ok: true,
      value: {
        enabled: true,
        title: 'Hi',
        body: 'line 1\nline 2',
        video: { url: 'https://example.com/a.mp4', posterUrl: 'https://example.com/c.jpg' },
        buttonLabel: 'Go',
      },
    });
  });

  it('an empty or blank title or button label has its own message', () => {
    expect(errorsOf(content({ title: ' ', buttonLabel: '\t' }))).toEqual({ title: 'Add a title.', buttonLabel: 'Add a button label.' });
  });

  it('missing or wrong-typed fields are errors, never defaults', () => {
    expect(errorsOf({})).toEqual({ enabled: 'enabled must be true or false.', title: 'Add a title.', buttonLabel: 'Add a button label.' });
    expect(errorsOf(null)).toHaveProperty('enabled');
    expect(errorsOf(content({ enabled: 'true' }))).toEqual({ enabled: 'enabled must be true or false.' });
    expect(errorsOf(content({ title: 5 }))).toEqual({ title: 'Add a title.' });
    expect(errorsOf(content({ video: 'https://example.com/a.mp4' }))).toEqual({ video: 'video must be an object with a url, or null.' });
    expect(errorsOf(content({ video: ['https://example.com/a.mp4'] }))).toEqual({ video: 'video must be an object with a url, or null.' });
  });

  it('extra fields are dropped from the cleaned value', () => {
    const result = validateIntroContent({ ...content(), updatedBy: 'someone', slides: [], video: { url: 'https://example.com/a.mp4', extra: 1 } });
    expect(result).toEqual({
      ok: true,
      value: { enabled: true, title: 'Welcome', body: 'Hello.', video: { url: 'https://example.com/a.mp4' }, buttonLabel: 'Go' },
    });
  });

  it('an old slide-shaped document fails validation (no title)', () => {
    const old = { enabled: true, buttonLabel: 'Get started', slides: [{ title: 'Welcome', body: 'Hello' }] };
    expect(errorsOf(old)).toEqual({ title: 'Add a title.' });
  });
});

describe('the video', () => {
  it('none: null or missing is no video', () => {
    expect(validateIntroContent(content({ video: null }))).toMatchObject({ ok: true, value: { video: null } });
    expect(validateIntroContent(content({ video: undefined }))).toMatchObject({ ok: true, value: { video: null } });
  });

  it('accepts an https link of up to 2048 characters, including our upload URLs', () => {
    expect(videoUrlError('https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4')).toBeNull();
    expect(videoUrlError('https://firebasestorage.googleapis.com/v0/b/p/o/intros%2Fvideos%2Fa.mp4?alt=media&token=t')).toBeNull();
    const long = `https://example.com/${'a'.repeat(2048 - 'https://example.com/'.length)}`;
    expect(long.length).toBe(2048);
    expect(videoUrlError(long)).toBeNull();
    expect(videoUrlError(`${long}b`)).toBe('Shorten this to 2048 characters.');
  });

  it('refuses http, javascript:, data:, relative and malformed links, and an empty url', () => {
    for (const url of ['http://example.com/a.mp4', 'javascript:alert(1)', 'data:video/mp4;base64,AAAA', '/a.mp4', 'example.com/a.mp4', 'https://']) {
      expect(videoUrlError(url), url).toBe(VIDEO_URL);
    }
    expect(errorsOf(content({ video: { url: '' } }))).toEqual({ 'video.url': VIDEO_URL });
    expect(errorsOf(content({ video: {} }))).toEqual({ 'video.url': VIDEO_URL });
  });

  it('refuses YouTube and Vimeo page links with the §2A message, http or https, any subdomain', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=abc',
      'https://youtube.com/watch?v=abc',
      'https://m.youtube.com/watch?v=abc',
      'https://youtu.be/abc',
      'https://www.youtube-nocookie.com/embed/abc',
      'https://vimeo.com/123',
      'https://player.vimeo.com/video/123',
      'http://www.youtube.com/watch?v=abc',
    ]) {
      expect(isVideoPageLink(url), url).toBe(true);
      expect(videoUrlError(url), url).toBe(PAGE);
    }
    expect(errorsOf(content({ video: { url: 'https://youtu.be/abc' } }))).toEqual({ 'video.url': PAGE });
  });

  it('does not mistake look-alike hosts for page hosts', () => {
    for (const url of ['https://notyoutube.com/a.mp4', 'https://example.com/youtube.com/a.mp4', 'https://vimeo.com.example.org/a.mp4', 'not a url']) {
      expect(isVideoPageLink(url), url).toBe(false);
    }
  });

  it('the cover image: empty is dropped; https up to 2048; anything else refused', () => {
    expect(validateIntroContent(content({ video: { url: 'https://example.com/a.mp4', posterUrl: '' } }))).toMatchObject({
      ok: true,
      value: { video: { url: 'https://example.com/a.mp4' } },
    });
    expect(errorsOf(content({ video: { url: 'https://example.com/a.mp4', posterUrl: 'http://example.com/c.jpg' } }))).toEqual({ 'video.posterUrl': IMAGE_URL });
    expect(errorsOf(content({ video: { url: 'https://example.com/a.mp4', posterUrl: `https://example.com/${'c'.repeat(2048)}` } }))).toEqual({
      'video.posterUrl': 'Shorten this to 2048 characters.',
    });
    expect(isAllowedImageUrl('')).toBe(true);
    expect(isAllowedImageUrl('javascript:alert(1)')).toBe(false);
    expect(INTRO_LIMITS.url).toBe(2048);
  });
});

describe('the editor default', () => {
  it('is Enabled off, no title, no text, no video, "Get started"', () => {
    expect(DEFAULT_INTRO_CONTENT).toEqual({ enabled: false, title: '', body: '', video: null, buttonLabel: 'Get started' });
  });

  it('is deliberately not saveable as it stands (no title)', () => {
    expect(errorsOf(DEFAULT_INTRO_CONTENT)).toEqual({ title: 'Add a title.' });
  });
});

describe('canOpenIntro — the free moment', () => {
  it('opens anywhere outside checkout when no dialog is open', () => {
    for (const pathname of ['/', '/products', '/store/catalogue', '/admin', '/checkouts', '/cart']) {
      expect(canOpenIntro({ pathname, dialogOpen: false }), pathname).toBe(true);
    }
  });

  it('never on /checkout or below it', () => {
    expect(canOpenIntro({ pathname: '/checkout', dialogOpen: false })).toBe(false);
    expect(canOpenIntro({ pathname: '/checkout/abc', dialogOpen: false })).toBe(false);
  });

  it('never while another dialog is open', () => {
    expect(canOpenIntro({ pathname: '/', dialogOpen: true })).toBe(false);
  });
});

describe('shouldAutoplay', () => {
  it('autoplays (muted) only without reduced motion and without Data Saver', () => {
    expect(shouldAutoplay({ reducedMotion: false, saveData: false })).toBe(true);
    expect(shouldAutoplay({ reducedMotion: true, saveData: false })).toBe(false);
    expect(shouldAutoplay({ reducedMotion: false, saveData: true })).toBe(false);
    expect(shouldAutoplay({ reducedMotion: true, saveData: true })).toBe(false);
  });
});
