// Validates application fields and counts application history independently of the UI.
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';

export const applicationSources = {
  linkedin: 'LinkedIn',
  company_site: 'Company site',
  referral: 'Referral',
  event: 'Event',
  other: 'Other',
} as const;

export type ApplicationSource = keyof typeof applicationSources;
type ApplicationIdentity = { company: string; role: string; appliedOn: string };

export function jobLink(input: string): { value: string | null; error?: never } | { value?: never; error: string } {
  const link = input.trim();
  if (!link) return { value: null };
  if (/^http:/i.test(link)) return { error: 'Use https:// for the job link.' };
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(link) ? link : `https://${link}`;
  if (/^https:\/\/[^/\s?#]/i.test(candidate) && !/[\s\\]/u.test(candidate)) {
    try {
      const url = new URL(candidate);
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) {
        return { value: candidate.replace(/^https:\/\//i, 'https://') };
      }
    } catch {
      // Invalid URL.
    }
  }
  return { error: 'Enter a valid HTTPS job link.' };
}

export function validateApplication(input: ApplicationIdentity & { jobLink: string }, today = toLocalDateString(new Date())) {
  const errors: Record<string, string> = {};
  if (!input.company.trim()) errors.company = 'Enter a company.';
  if (!input.role.trim()) errors.role = 'Enter a role.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.appliedOn) ||
    toLocalDateString(parseLocalDateString(input.appliedOn)) !== input.appliedOn) {
    errors.appliedOn = 'Choose a valid application date.';
  } else if (input.appliedOn > today) {
    errors.appliedOn = 'Choose today or an earlier date.';
  }
  const linkError = jobLink(input.jobLink).error;
  if (linkError) errors.jobLink = linkError;
  return errors;
}

export function applicationCounts(entries: readonly { tailoringNote: string | null }[]) {
  return {
    totalApplications: entries.length,
    tailoredApplications: entries.filter(({ tailoringNote }) => Boolean(tailoringNote?.trim())).length,
  };
}
