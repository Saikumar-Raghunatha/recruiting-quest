// Reads scoped sponsorship summaries and saves reports and confirmations through RPCs.

import { sponsorshipEvidenceLink, type SponsorshipDraft, type SponsorshipReport } from '@/game/sponsorship';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

type ReportRow = {
  id: string; squad_id: string; company: string; role_type: string | null; reported_by: string | null;
  reporter_name: string | null; sponsors: SponsorshipReport['sponsors']; visa_types: SponsorshipReport['visaTypes'];
  evidence_type: SponsorshipReport['evidenceType']; evidence_note: string; evidence_link: string | null;
  report_date: string; created_at: string; confirmation_count: number; confirmed_by_me: boolean; is_mine: boolean; show_name: boolean;
};

function localZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export async function listSponsorshipReports(squadId: string, company?: string): Promise<SponsorshipReport[]> {
  const rows: ReportRow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.rpc('list_sponsorship_reports', {
      target_squad: squadId, target_company: company ?? null,
    }).order('report_date', { ascending: false }).order('created_at', { ascending: false }).order('id')
      .range(offset, offset + pageSize - 1);
    if (error) {
      logSupabaseError('sponsorshipRepo.listSponsorshipReports', error);
      throw new UserFacingError('Could not load the Sponsorship Board. Try again.');
    }
    rows.push(...(data as ReportRow[]));
    if (data.length < pageSize) break;
  }
  return rows.map((row) => ({
    id: row.id, squadId: row.squad_id, company: row.company, roleType: row.role_type, reportedBy: row.reported_by,
    reporterName: row.reporter_name, sponsors: row.sponsors, visaTypes: row.visa_types, evidenceType: row.evidence_type,
    evidenceNote: row.evidence_note, evidenceLink: row.evidence_link, reportDate: row.report_date, createdAt: row.created_at,
    confirmationCount: row.confirmation_count, confirmedByMe: row.confirmed_by_me, isMine: row.is_mine, showName: row.show_name,
  }));
}

export async function saveSponsorshipReport(squadId: string, draft: SponsorshipDraft) {
  const { data, error } = await supabase.rpc('save_sponsorship_report', {
    target_squad: squadId, local_zone: localZone(),
    details: {
      company: draft.company.trim(), role_type: draft.roleType?.trim() || null, sponsors: draft.sponsors,
      visa_types: draft.visaTypes, evidence_type: draft.evidenceType, evidence_note: draft.evidenceNote.trim(),
      evidence_link: sponsorshipEvidenceLink(draft.evidenceLink), report_date: draft.reportDate, show_name: draft.showName,
    },
  });
  if (error) {
    logSupabaseError('sponsorshipRepo.saveSponsorshipReport', error);
    throw new UserFacingError(error.code === '22023' ? 'Check the report details and try again.' : 'Could not save the report. Try again.');
  }
  return data as { xp: number; alreadySaved: boolean };
}

export async function confirmSponsorshipReport(squadId: string, reportId: string) {
  const { data, error } = await supabase.rpc('confirm_sponsorship_report', {
    target_squad: squadId, target_report: reportId, local_zone: localZone(),
  });
  if (error) {
    logSupabaseError('sponsorshipRepo.confirmSponsorshipReport', error);
    throw new UserFacingError('Could not confirm this report. Try again.');
  }
  return data as { xp: number; alreadySaved: boolean };
}
