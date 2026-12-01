// Groups sponsorship evidence and validates draft reports for the squad board.

import { jobLink } from './application';
import { toLocalDateString } from '@/utils/dates';

export const SPONSORSHIP_DISCLAIMER = "Community-reported by squadmates. Not legal advice. Always confirm with the employer or your school's international office.";
export const ASK_RECRUITER = 'Does your team sponsor work authorization for international students, including OPT and STEM OPT extensions and H-1B?';

export const SPONSORSHIP_STATUS = { yes: 'Sponsors', no: "Doesn't sponsor", unsure: 'Unsure' } as const;
export const VISA_TYPES = { cpt: 'CPT', opt: 'OPT', stem_opt: 'STEM OPT', h1b: 'H-1B', other: 'Other' } as const;
export const EVIDENCE_TYPES = {
  job_posting: 'Job posting wording', recruiter: 'Recruiter or HR said', employee: 'Employee said',
  past_hires: 'Past hires', public_data: 'Public data', other: 'Other',
} as const;

export type Sponsors = keyof typeof SPONSORSHIP_STATUS;
export type VisaType = keyof typeof VISA_TYPES;
export type EvidenceType = keyof typeof EVIDENCE_TYPES;

export type SponsorshipDraft = {
  company: string;
  roleType: string | null;
  sponsors: Sponsors | null;
  visaTypes: VisaType[];
  evidenceType: EvidenceType | null;
  evidenceNote: string;
  evidenceLink: string | null;
  reportDate: string;
  showName: boolean;
};

export type SponsorshipReport = SponsorshipDraft & {
  id: string;
  squadId: string;
  reportedBy: string | null;
  reporterName: string | null;
  sponsors: Sponsors;
  evidenceType: EvidenceType;
  createdAt: string;
  confirmationCount: number;
  confirmedByMe: boolean;
  isMine: boolean;
};

export function companyKey(company: string) {
  return company.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function sponsorshipEvidenceLink(link: string | null): string | null {
  if (!link?.trim() || !/^https:\/\//i.test(link.trim())) return null;
  const check = jobLink(link);
  return check.value ? new URL(check.value).toString() : null;
}

export function validateSponsorshipDraft(draft: SponsorshipDraft) {
  const errors: Partial<Record<keyof SponsorshipDraft, string>> = {};
  if (!draft.company.trim()) errors.company = 'Enter a company.';
  else if (draft.company.trim().length > 120) errors.company = 'Use 120 characters or fewer.';
  if ((draft.roleType?.trim().length ?? 0) > 120) errors.roleType = 'Use 120 characters or fewer.';
  if (!draft.sponsors) errors.sponsors = 'Choose a sponsorship status.';
  if (!draft.evidenceType) errors.evidenceType = 'Choose a type of evidence.';
  if (draft.evidenceType === 'other' && !draft.evidenceNote.trim()) errors.evidenceNote = 'Add a short note about your evidence.';
  if (draft.evidenceNote.trim().length > 280) errors.evidenceNote = 'Use 280 characters or fewer.';
  if (draft.evidenceLink?.trim() && !sponsorshipEvidenceLink(draft.evidenceLink)) errors.evidenceLink = 'Enter a valid HTTPS link.';
  return errors;
}

export function groupSponsorshipReports(reports: SponsorshipReport[]) {
  const groups = new Map<string, SponsorshipReport[]>();
  for (const report of reports) {
    const key = companyKey(report.company);
    const group = groups.get(key);
    if (group) group.push(report);
    else groups.set(key, [report]);
  }
  return Array.from(groups, ([key, group]) => {
    group.sort((a, b) => b.reportDate.localeCompare(a.reportDate) || Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
    return {
      key,
      latest: group[0],
      reports: group,
      mixed: group.some(({ sponsors }) => sponsors === 'yes') && group.some(({ sponsors }) => sponsors === 'no'),
      confirmations: group.reduce((total, report) => total + report.confirmationCount, 0),
    };
  }).sort((a, b) => b.latest.reportDate.localeCompare(a.latest.reportDate) || a.key.localeCompare(b.key));
}

export type SponsorshipCompany = ReturnType<typeof groupSponsorshipReports>[number];

export function isSponsorshipStale(reportDate: string, today = new Date()) {
  const year = today.getFullYear() - 1;
  const month = today.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const anniversary = new Date(year, month, Math.min(daysInMonth, today.getDate()));
  return reportDate < toLocalDateString(anniversary);
}
