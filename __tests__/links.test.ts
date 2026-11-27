// Unit tests for src/game/links.ts — the link cases from docs/05 §9.

import { validateLink } from '@/game/links';

describe('validateLink', () => {
  it('accepts a LinkedIn profile link for the LinkedIn mission', () => {
    expect(validateLink('S1_UPDATE_LINKEDIN', 'https://www.linkedin.com/in/x')).toEqual({ ok: true });
  });

  it('rejects a link on the wrong site for the LinkedIn mission', () => {
    const result = validateLink('S1_UPDATE_LINKEDIN', 'https://google.com');
    expect(result.ok).toBe(false);
  });

  it('rejects a non-https LinkedIn link', () => {
    const result = validateLink('S1_UPDATE_LINKEDIN', 'http://linkedin.com');
    expect(result.ok).toBe(false);
  });

  it('accepts a Google Drive link for the résumé mission', () => {
    expect(validateLink('S1_UPLOAD_RESUME', 'https://drive.google.com/file/d/abc')).toEqual({ ok: true });
  });

  it('rejects a Dropbox-shaped host that is not actually dropbox.com', () => {
    const result = validateLink('S1_UPLOAD_RESUME', 'https://notdropbox.com/file');
    expect(result.ok).toBe(false);
  });
});
