// Shows squad sponsorship reports, their evidence and confirmations, and the add form.

import DateTimePicker from '@react-native-community/datetimepicker';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Linking, Platform, RefreshControl, Text, View } from 'react-native';

import { AccessibleSwitch } from '@/components/AccessibleSwitch';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { StackScrollView } from '@/components/StackScrollView';
import { TextField } from '@/components/TextField';
import { useGame } from '@/context/GameContext';
import {
  ASK_RECRUITER, companyKey, EVIDENCE_TYPES, groupSponsorshipReports, isSponsorshipStale,
  SPONSORSHIP_DISCLAIMER, SPONSORSHIP_STATUS, validateSponsorshipDraft, VISA_TYPES,
  type EvidenceType, type SponsorshipCompany, type SponsorshipDraft, type SponsorshipReport, type Sponsors, type VisaType,
} from '@/game/sponsorship';
import { confirmSponsorshipReport, listSponsorshipReports, saveSponsorshipReport } from '@/repo/sponsorshipRepo';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';
import { userFacingMessage } from '@/utils/userFacingError';

const statuses = Object.keys(SPONSORSHIP_STATUS) as Sponsors[];
const visas = Object.keys(VISA_TYPES) as VisaType[];
const evidence = Object.keys(EVIDENCE_TYPES) as EvidenceType[];

function dateLabel(date: string) {
  return parseLocalDateString(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function confirmationsLabel(count: number) {
  return `${count} ${count === 1 ? 'confirmation' : 'confirmations'}`;
}

export default function SponsorshipBoardRoute() {
  const { profile } = useGame();
  const { company, view } = useLocalSearchParams<{ company?: string; view?: string }>();
  const styles = useStyles();

  if (!profile?.squadId) {
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text style={styles.note}>Join a squad to browse its Sponsorship Board.</Text>
      </StackScrollView>
    );
  }
  const name = typeof company === 'string' ? company : '';
  const membership = `${profile.id}:${profile.squadId}`;
  return view === 'report'
    ? <SponsorshipForm key={membership} squadId={profile.squadId} initialCompany={name} />
    : <SponsorshipBoard key={membership} squadId={profile.squadId} initialCompany={name} />;
}

function SponsorshipBoard({ squadId, initialCompany }: { squadId: string; initialCompany: string }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { refreshProfile } = useGame();
  const [reports, setReports] = useState<SponsorshipReport[]>([]);
  const [search, setSearch] = useState(initialCompany);
  const [status, setStatus] = useState<Sponsors | null>(null);
  const [visa, setVisa] = useState<VisaType | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);
  const [receipt, setReceipt] = useState<{ id: string; message: string } | null>(null);
  const [busyReport, setBusyReport] = useState<string | null>(null);
  const readVersion = useRef(0);
  const confirming = useRef(false);

  const refresh = useCallback(async () => {
    const version = ++readVersion.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listSponsorshipReports(squadId);
      if (version === readVersion.current) setReports(data);
    } catch (error) {
      if (version === readVersion.current) setLoadError(userFacingMessage(error, 'Could not load the Sponsorship Board.'));
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  }, [squadId]);

  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { readVersion.current += 1; };
  }, [refresh]));

  async function confirm(report: SponsorshipReport) {
    if (confirming.current) return;
    confirming.current = true;
    setBusyReport(report.id);
    setActionError(null);
    setReceipt(null);
    try {
      const result = await confirmSponsorshipReport(squadId, report.id);
      readVersion.current += 1;
      setReports((previous) => previous.map((item) => item.id === report.id
        ? { ...item, confirmedByMe: true, confirmationCount: item.confirmationCount + (item.confirmedByMe || result.alreadySaved ? 0 : 1) }
        : item));
      setReceipt({ id: report.id, message: result.xp ? `Confirmed · +${result.xp} XP` : 'Confirmed' });
      void refresh();
      if (result.xp) void refreshProfile();
    } catch (error) {
      setActionError({ id: report.id, message: userFacingMessage(error, 'Could not confirm this report.') });
    } finally {
      confirming.current = false;
      setBusyReport(null);
    }
  }

  function addReport(company = '') {
    router.push({ pathname: '/sponsorship-board', params: { view: 'report', company } });
  }

  const key = companyKey(search);
  const exact = Boolean(key && initialCompany && key === companyKey(initialCompany));
  const cards = groupSponsorshipReports(reports).filter((card) =>
    (exact ? card.key === key : card.key.includes(key))
    && card.reports.some((report) => (!status || report.sponsors === status) && (!visa || report.visaTypes.includes(visa))));

  return (
    <StackScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading && reports.length > 0} onRefresh={() => void refresh()} tintColor={colors.textMuted} />}>
      <Text style={styles.note}>{SPONSORSHIP_DISCLAIMER}</Text>
      <Button label="Add report" onPress={() => addReport(search)} />
      <TextField label="Search by company" value={search} onChangeText={setSearch} />
      {exact ? <Button label="Show all companies" variant="secondary" onPress={() => setSearch('')} /> : null}
      <Text style={styles.label}>Sponsorship status</Text>
      <View style={styles.chips}>
        <Chip label="Any status" selected={!status} onPress={() => setStatus(null)} />
        {statuses.map((value) => (
          <Chip key={value} label={SPONSORSHIP_STATUS[value]} selected={status === value} onPress={() => setStatus(status === value ? null : value)} />
        ))}
      </View>
      <Text style={styles.label}>Visa type</Text>
      <View style={styles.chips}>
        <Chip label="Any visa" selected={!visa} onPress={() => setVisa(null)} />
        {visas.map((value) => <Chip key={value} label={VISA_TYPES[value]} selected={visa === value} onPress={() => setVisa(visa === value ? null : value)} />)}
      </View>
      {loadError ? (
        <>
          <Text accessibilityRole="alert" style={styles.error}>{loadError}</Text>
          <Button label="Try again" variant="secondary" onPress={() => void refresh()} />
        </>
      ) : null}
      {loading && reports.length === 0 ? <ActivityIndicator color={colors.textMuted} /> : null}
      {!loading && !loadError && cards.length === 0 ? (
        <Text style={styles.note}>{reports.length ? 'No reports match these filters.' : 'No reports yet. Share what you know with your squad.'}</Text>
      ) : null}
      {cards.map((card) => (
        <CompanyCard key={card.key} card={card} busyReport={busyReport} onConfirm={(report) => void confirm(report)}
          actionError={actionError} receipt={receipt} />
      ))}
    </StackScrollView>
  );
}

function CompanyCard({ card, busyReport, onConfirm, actionError, receipt }: {
  card: SponsorshipCompany;
  busyReport: string | null;
  onConfirm: (report: SponsorshipReport) => void;
  actionError: { id: string; message: string } | null;
  receipt: { id: string; message: string } | null;
}) {
  const styles = useStyles();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { latest } = card;

  function openEvidence(url: string) {
    setError(null);
    void Linking.openURL(url).catch(() => setError('Could not open the evidence link.'));
  }

  async function copyQuestion() {
    setError(null);
    try {
      if (!await Clipboard.setStringAsync(ASK_RECRUITER)) throw new Error('Clipboard unavailable');
      setCopied(true);
    } catch {
      setError('Could not copy the question. You can still select the text.');
    }
  }

  return (
    <Card>
      <Text accessibilityRole="header" style={styles.heading}>{latest.company}</Text>
      <View style={styles.chips}>
        <Text style={styles.status}>{card.mixed ? 'Mixed reports' : SPONSORSHIP_STATUS[latest.sponsors]}</Text>
        {isSponsorshipStale(latest.reportDate) ? <Text style={styles.stale}>Stale</Text> : null}
      </View>
      {card.mixed ? <Text style={styles.note}>Latest report · {SPONSORSHIP_STATUS[latest.sponsors]}</Text> : null}
      <Text style={styles.note}>{confirmationsLabel(card.confirmations)} · {dateLabel(latest.reportDate)}</Text>
      {card.reports.map((report) => (
        <View key={report.id} style={styles.report}>
          <Text style={styles.label}>
            {SPONSORSHIP_STATUS[report.sponsors]}{report.roleType ? ` · ${report.roleType}` : ''}
          </Text>
          <Text style={styles.note}>Reported by {report.reporterName ?? 'a squadmate'} · {dateLabel(report.reportDate)}</Text>
          {report.visaTypes.length > 0 ? <Text style={styles.body}>{report.visaTypes.map((type) => VISA_TYPES[type]).join(' · ')}</Text> : null}
          <Text style={styles.body}>{EVIDENCE_TYPES[report.evidenceType]}</Text>
          {report.evidenceNote ? <Text style={styles.note}>{report.evidenceNote}</Text> : null}
          {report.evidenceLink ? <Button label="Open evidence" variant="secondary"
            onPress={() => { if (report.evidenceLink) openEvidence(report.evidenceLink); }} /> : null}
          <Text style={styles.note}>{confirmationsLabel(report.confirmationCount)}</Text>
          {!report.isMine && !report.confirmedByMe ? (
            <Button label="Same for me" variant="secondary" onPress={() => onConfirm(report)}
              loading={busyReport === report.id} disabledReason={busyReport && busyReport !== report.id ? 'Finishing your confirmation.' : null} />
          ) : report.confirmedByMe && receipt?.id !== report.id ? <Text style={styles.note}>You confirmed this.</Text> : null}
          {actionError?.id === report.id ? <Text accessibilityRole="alert" style={styles.error}>{actionError.message}</Text> : null}
          {receipt?.id === report.id ? <Text accessibilityLiveRegion="polite" style={styles.note}>{receipt.message}</Text> : null}
        </View>
      ))}
      <Text style={styles.note}>{SPONSORSHIP_DISCLAIMER}</Text>
      <Text accessibilityRole="header" style={styles.label}>Ask the recruiter</Text>
      <Text selectable style={styles.body}>{ASK_RECRUITER}</Text>
      <Button label={copied ? 'Question copied' : 'Copy question'} variant="secondary" onPress={() => void copyQuestion()} />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </Card>
  );
}

function SponsorshipForm({ initialCompany, squadId }: { initialCompany: string; squadId: string }) {
  const styles = useStyles();
  const { scheme } = useAppTheme();
  const router = useRouter();
  const { refreshProfile } = useGame();
  const [draft, setDraft] = useState<SponsorshipDraft>({
    company: initialCompany, roleType: null, sponsors: null, visaTypes: [], evidenceType: null,
    evidenceNote: '', evidenceLink: null, reportDate: toLocalDateString(new Date()), showName: false,
  });
  const [errors, setErrors] = useState<ReturnType<typeof validateSponsorshipDraft>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState<{ xp: number; alreadySaved: boolean } | null>(null);
  const [showDate, setShowDate] = useState(false);
  const saving = useRef(false);

  function setField<Key extends keyof SponsorshipDraft>(field: Key, value: SponsorshipDraft[Key]) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
  }

  async function save() {
    if (saving.current) return;
    const nextErrors = validateSponsorshipDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    saving.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      const result = await saveSponsorshipReport(squadId, draft);
      setSaved(result);
      if (result.xp) void refreshProfile();
    } catch (error) {
      setSaveError(userFacingMessage(error, 'Could not save the report.'));
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  if (saved) return (
    <StackScrollView contentContainerStyle={styles.content}>
      <Card>
        <Text accessibilityRole="header" style={styles.heading}>{saved.alreadySaved ? 'Report already on the board' : 'Report shared'}</Text>
        {saved.xp > 0 ? <Text accessibilityLiveRegion="polite" style={styles.status}>+{saved.xp} XP</Text> : null}
        <Button label="Done" onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/sponsorship-board');
        }} />
      </Card>
    </StackScrollView>
  );

  return (
    <StackScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.heading}>Add sponsorship report</Text>
      <TextField label="Company (required)" maxLength={120} value={draft.company}
        onChangeText={(value) => setField('company', value)} error={errors.company} />
      <TextField label="Role type (optional)" maxLength={120} value={draft.roleType ?? ''}
        onChangeText={(value) => setField('roleType', value)} error={errors.roleType} />
      <Text style={styles.label}>Sponsorship status (required)</Text>
      <View style={styles.chips}>
        {statuses.map((value) => (
          <Chip key={value} label={SPONSORSHIP_STATUS[value]} selected={draft.sponsors === value} onPress={() => setField('sponsors', value)} />
        ))}
      </View>
      {errors.sponsors ? <Text accessibilityRole="alert" style={styles.error}>{errors.sponsors}</Text> : null}
      <Text style={styles.label}>Visa types (optional)</Text>
      <View style={styles.chips}>
        {visas.map((value) => (
          <Chip key={value} checkbox label={VISA_TYPES[value]} selected={draft.visaTypes.includes(value)}
            onPress={() => setField('visaTypes', draft.visaTypes.includes(value)
              ? draft.visaTypes.filter((type) => type !== value) : [...draft.visaTypes, value])} />
        ))}
      </View>
      <Text style={styles.label}>Evidence type (required)</Text>
      <View style={styles.chips}>
        {evidence.map((value) => (
          <Chip key={value} label={EVIDENCE_TYPES[value]} selected={draft.evidenceType === value} onPress={() => setField('evidenceType', value)} />
        ))}
      </View>
      {errors.evidenceType ? <Text accessibilityRole="alert" style={styles.error}>{errors.evidenceType}</Text> : null}
      <TextField label={draft.evidenceType === 'other' ? 'Evidence note (required)' : 'Evidence note (optional)'}
        multiline maxLength={280} value={draft.evidenceNote} onChangeText={(value) => setField('evidenceNote', value)} error={errors.evidenceNote} />
      <TextField label="Evidence link (optional)" autoCapitalize="none" autoCorrect={false} keyboardType="url"
        value={draft.evidenceLink ?? ''} onChangeText={(value) => setField('evidenceLink', value)} error={errors.evidenceLink} />
      <Text style={styles.label}>Report date</Text>
      {showDate ? (
        <DateTimePicker value={parseLocalDateString(draft.reportDate)} maximumDate={new Date()} mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'} themeVariant={scheme} onChange={(event, selected) => {
            setShowDate(false);
            if (event.type !== 'dismissed' && selected) setField('reportDate', toLocalDateString(selected));
          }} />
      ) : <Button label={dateLabel(draft.reportDate)} accessibilityLabel={`Report date, ${dateLabel(draft.reportDate)}`}
        variant="secondary" onPress={() => { Keyboard.dismiss(); setShowDate(true); }} />}
      <AccessibleSwitch label="Show my name on this report" value={draft.showName} onValueChange={(value) => setField('showName', value)} />
      {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
      <Button label="Save report" onPress={() => void save()} loading={isSaving} />
    </StackScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  content: { padding: spacing.xl, gap: spacing.md },
  heading: { color: colors.text, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
  label: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  body: { color: colors.text, fontSize: fontSizes.md },
  note: { color: colors.textMuted, fontSize: fontSizes.sm },
  status: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  stale: { color: colors.warning, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  report: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
