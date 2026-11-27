// Link evidence checks (docs/05 §6.4): before a link is accepted, it must start with
// https:// and be on the mission's allowed sites. Pure logic only (docs/07 §3) — no
// network call, just string/URL checks — so it's fully unit-tested.

import { ALLOWED_LINK_SITES } from './catalog';

export type LinkValidation = { ok: true } | { ok: false; message: string };

/** Per-mission "doesn't look right" message (docs/05 §6.4 gives the LinkedIn wording exactly). */
const SITE_MISMATCH_MESSAGE: Partial<Record<string, string>> = {
  S1_UPDATE_LINKEDIN: "This doesn't look like a LinkedIn link.",
  S1_UPLOAD_RESUME: "This doesn't look like a Google Drive, OneDrive or Dropbox link.",
  S1_RESUME_FEEDBACK: "This doesn't look like a Google Drive, OneDrive or Dropbox link.",
  REC_REWORK_RESUME: "This doesn't look like a Google Drive, OneDrive or Dropbox link.",
};

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** True if `hostname` is exactly `site`, or a subdomain of it (e.g. `www.linkedin.com`). */
function matchesSite(hostname: string, site: string): boolean {
  return hostname === site || hostname.endsWith(`.${site}`);
}

/**
 * Checks a link submitted as evidence for `templateKey` (docs/05 §6.4). A template with no
 * entry in `ALLOWED_LINK_SITES` only needs the https:// check — every mission that takes a
 * link evidence or attachment has an entry, so this only applies to a caller's mistake.
 */
export function validateLink(templateKey: string, url: string): LinkValidation {
  const trimmed = url.trim();

  if (!trimmed.startsWith('https://')) {
    return { ok: false, message: 'The link must start with https://.' };
  }

  const allowedSites = ALLOWED_LINK_SITES[templateKey];
  if (!allowedSites) return { ok: true };

  const hostname = hostnameOf(trimmed);
  if (!hostname || !allowedSites.some((site) => matchesSite(hostname, site))) {
    return { ok: false, message: SITE_MISMATCH_MESSAGE[templateKey] ?? "This doesn't look like an allowed link for this mission." };
  }

  return { ok: true };
}
