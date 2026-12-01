// Looks up a typed company against the active squad’s sponsorship reports.

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { Chip } from '@/components/Chip';
import { groupSponsorshipReports, SPONSORSHIP_STATUS, type SponsorshipCompany } from '@/game/sponsorship';
import { listSponsorshipReports } from '@/repo/sponsorshipRepo';

export function SponsorshipCompanyBadge({ company, squadId }: { company: string; squadId: string }) {
  const router = useRouter();
  const name = company.trim();
  const [result, setResult] = useState<{ squadId: string; company: string; summary: SponsorshipCompany | undefined }>();

  useFocusEffect(useCallback(() => {
    if (!name) return;
    let current = true;
    const lookup = setTimeout(() => {
      void listSponsorshipReports(squadId, name).then(
        (reports) => { if (current) setResult({ squadId, company: name, summary: groupSponsorshipReports(reports)[0] }); },
        () => { if (current) setResult(undefined); },
      );
    }, 250);
    return () => { current = false; clearTimeout(lookup); };
  }, [name, squadId]));

  if (result?.company !== name || result?.squadId !== squadId) return null;
  const card = result.summary;
  const label = card?.mixed ? 'Mixed' : card && card.latest.sponsors !== 'unsure'
    ? SPONSORSHIP_STATUS[card.latest.sponsors] : card ? 'No data' : 'No data · Add what you know';
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Chip label={label} selected={false} onPress={() => router.push({
        pathname: '/sponsorship-board',
        params: { company: card?.latest.company ?? name, ...(card ? {} : { view: 'report' }) },
      })} />
    </View>
  );
}
