// Covers normalization, latest and conflicting reports, staleness, and form validation.
import { companyKey, groupSponsorshipReports, isSponsorshipStale, validateSponsorshipDraft, type SponsorshipReport } from '@/game/sponsorship';

const latest: SponsorshipReport = {
  id: 'latest', squadId: 'squad', company: 'Example Co', roleType: null, reportedBy: null, reporterName: null,
  sponsors: 'yes', visaTypes: ['opt'], evidenceType: 'public_data', evidenceNote: '', evidenceLink: null,
  reportDate: '2026-12-01', createdAt: '2026-12-01T19:00:00Z', confirmationCount: 1, confirmedByMe: false, isMine: false, showName: false,
};

test('groups companies and keeps the latest report and all conflicting reports', () => {
  expect(companyKey(' example   CO ')).toBe('example co');
  const previous: SponsorshipReport = { ...latest, id: 'older', company: ' example   CO ', sponsors: 'no', reportDate: '2026-11-01' };
  const [card] = groupSponsorshipReports([previous, latest]);
  expect(card).toMatchObject({ latest, mixed: true, confirmations: 2, reports: [latest, previous] });
});

test('stale means strictly older than twelve calendar months', () => {
  const today = new Date(2026, 11, 1);
  expect(isSponsorshipStale('2025-11-30', today)).toBe(true);
  expect(isSponsorshipStale('2025-12-01', today)).toBe(false);
});

test('requires a note for other evidence and only accepts explicit HTTPS links', () => {
  const draft = { ...latest, evidenceType: 'other' as const, evidenceLink: 'http://example.com' };
  expect(validateSponsorshipDraft(draft)).toMatchObject({ evidenceNote: expect.any(String), evidenceLink: expect.any(String) });
  expect(validateSponsorshipDraft({ ...draft, evidenceNote: 'Asked directly', evidenceLink: 'https://example.com' })).toEqual({});
});
