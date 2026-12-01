// Renders the Mock Interview Quest brief, reviewer questions, and private feedback.

import * as Clipboard from 'expo-clipboard';
import storage from 'expo-sqlite/kv-store';
import { useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { TextField } from '@/components/TextField';
import {
  MOCK_INTERVIEW_NOTE_LIMIT, MOCK_INTERVIEW_TYPES, mockInterviewQuestions, validateMockInterviewBrief,
  type MockInterviewBrief, type MockInterviewFeedback, type MockInterviewType,
} from '@/game/mockInterview';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { squadInviteLink } from '@/utils/squadInvite';
import { userFacingMessage } from '@/utils/userFacingError';

const interviewTypes = Object.keys(MOCK_INTERVIEW_TYPES) as MockInterviewType[];

export function MockInterviewBriefForm({ squadmates, onSend }: {
  squadmates: { id: string; name: string }[];
  onSend: (reviewerId: string, brief: MockInterviewBrief) => Promise<void>;
}) {
  const styles = useStyles();
  const [reviewerId, setReviewerId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MockInterviewBrief>({
    company: '', role: '', type: 'mixed', jobUrl: null, topics: ['', '', ''], note: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);
  const sendLock = useRef(false);

  function change<Key extends keyof MockInterviewBrief>(key: Key, value: MockInterviewBrief[Key]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  async function send() {
    if (sendLock.current || sent) return;
    const selected = squadmates.find((member) => member.id === reviewerId);
    let validated: ReturnType<typeof validateMockInterviewBrief>;
    try {
      validated = validateMockInterviewBrief(selected?.id ?? null, draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check your interview brief and try again.');
      return;
    }
    sendLock.current = true;
    setIsSending(true);
    setError(null);
    try {
      await onSend(validated.reviewerId, validated.brief);
      setSent(true);
    } catch (err) {
      setError(userFacingMessage(err, 'Could not send the brief. Try again.'));
    } finally {
      sendLock.current = false;
      setIsSending(false);
    }
  }

  if (sent) return <Text style={styles.body} accessibilityLiveRegion="polite">Brief sent. Waiting for your squadmate’s feedback.</Text>;

  return (
    <>
      <Text style={styles.label}>Squadmate (required)</Text>
      <View style={styles.choices}>
        {squadmates.map(({ id, name }) => (
          <Chip key={id} label={name} selected={reviewerId === id} onPress={() => {
            setReviewerId(id);
            setError(null);
          }} />
        ))}
      </View>
      <TextField label="Company (required)" value={draft.company} onChangeText={(value) => change('company', value)} />
      <TextField label="Role (required)" value={draft.role} onChangeText={(value) => change('role', value)} />
      <TextField label="Job description link (optional)" value={draft.jobUrl ?? ''} placeholder="https://"
        keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={(value) => change('jobUrl', value)} />
      <Text style={styles.label}>Interview type</Text>
      <View style={styles.choices}>
        {interviewTypes.map((type) => (
          <Chip key={type} label={MOCK_INTERVIEW_TYPES[type]} selected={draft.type === type} onPress={() => change('type', type)} />
        ))}
      </View>
      <Text style={styles.label}>Top 3 skills or topics I want to be tested on (optional)</Text>
      {draft.topics.map((topic, index) => (
        <TextField key={index} label={`Skill or topic ${index + 1}`} value={topic}
          onChangeText={(value) => change('topics', draft.topics.map((current, position) => position === index ? value : current))} />
      ))}
      <TextField label="Anything your squadmate should know? (optional)" value={draft.note}
        maxLength={MOCK_INTERVIEW_NOTE_LIMIT} multiline onChangeText={(value) => change('note', value)} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <Button label="Send brief to squadmate" onPress={() => void send()} loading={isSending} />
    </>
  );
}

export function MockInterviewInvite({ inviteCode }: { inviteCode: string }) {
  const styles = useStyles();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState(false);

  async function copy() {
    try {
      const copied = await Clipboard.setStringAsync(squadInviteLink(inviteCode));
      if (!copied) throw new Error('Clipboard unavailable');
      setError(false);
      setNotice('Invite link copied.');
    } catch {
      setError(true);
      setNotice('Could not copy the invite link. Try again.');
    }
  }

  return (
    <>
      <Text style={styles.body}>A mock is easier with a partner. Invite a squadmate to practice with you.</Text>
      <Button label="Copy invite link" variant="secondary" onPress={() => void copy()} />
      {notice ? <Text style={error ? styles.error : styles.label} accessibilityLiveRegion="polite">{notice}</Text> : null}
    </>
  );
}

export function MockInterviewBriefCard({ brief }: { brief: MockInterviewBrief }) {
  const styles = useStyles();
  const [linkError, setLinkError] = useState(false);
  const url = brief.jobUrl;
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.heading}>Interview brief</Text>
      <Text style={styles.body}>{brief.role} · {brief.company}</Text>
      <Text style={styles.label}>{MOCK_INTERVIEW_TYPES[brief.type]}</Text>
      {brief.topics.length ? (
        <>
          <Text style={styles.label}>Skills and topics to test</Text>
          {brief.topics.map((topic, index) => <Text key={index} style={styles.body}>• {topic}</Text>)}
        </>
      ) : null}
      {brief.note ? <Text style={styles.body}>{brief.note}</Text> : null}
      {url ? <Button label="Open job description" variant="secondary"
        onPress={() => {
          setLinkError(false);
          void Linking.openURL(url).catch(() => setLinkError(true));
        }} /> : null}
      {linkError ? <Text style={styles.error} accessibilityRole="alert">Could not open the job description link.</Text> : null}
    </Card>
  );
}

export function MockInterviewQuestionPlan({ brief, storageKey }: { brief: MockInterviewBrief; storageKey: string }) {
  const styles = useStyles();
  const questions = mockInterviewQuestions(brief);
  const [checked, setChecked] = useState<number[]>(() => {
    try {
      const saved: unknown = JSON.parse(storage.getItemSync(storageKey) ?? '[]');
      return Array.isArray(saved) ? saved.filter((item) => Number.isInteger(item) && item >= 0 && item < questions.length) : [];
    } catch {
      return [];
    }
  });
  const [saveError, setSaveError] = useState(false);

  function toggle(index: number) {
    const next = checked.includes(index) ? checked.filter((item) => item !== index) : [...checked, index];
    setChecked(next);
    try {
      storage.setItemSync(storageKey, JSON.stringify(next));
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }

  return (
    <Card>
      <Text accessibilityRole="header" style={styles.heading}>Suggested questions</Text>
      {questions.map((question, index) => (
        <AccessiblePressable key={question} accessibilityRole="checkbox" accessibilityLabel={question}
          accessibilityState={{ checked: checked.includes(index) }} onPress={() => toggle(index)}>
          <Text style={styles.body}>{checked.includes(index) ? '☑' : '☐'} {question}</Text>
        </AccessiblePressable>
      ))}
      {saveError ? <Text style={styles.error} accessibilityRole="alert">Could not save your question picks on this device.</Text> : null}
    </Card>
  );
}

export function MockInterviewFeedbackForm({ onSubmit }: {
  onSubmit: (feedback: MockInterviewFeedback) => Promise<void>;
}) {
  const styles = useStyles();
  const [strongestAnswer, setStrongestAnswer] = useState('');
  const [improvement, setImprovement] = useState('');
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLock = useRef(false);
  const canSubmit = strongestAnswer.trim() && improvement.trim() && score !== null;

  async function submit() {
    if (!canSubmit || score === null || submitLock.current) return;
    submitLock.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ strongestAnswer: strongestAnswer.trim(), improvement: improvement.trim(), score, comment: comment.trim() });
    } catch (err) {
      setError(userFacingMessage(err, 'Could not save your feedback. Try again.'));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <Text accessibilityRole="header" style={styles.heading}>Quick feedback</Text>
      <Text style={styles.label}>Only your squadmate can read the feedback you submit.</Text>
      <TextField label="Strongest answer" value={strongestAnswer} onChangeText={setStrongestAnswer} multiline />
      <TextField label="One thing to improve" value={improvement} onChangeText={setImprovement} multiline />
      <Text style={styles.label}>Overall score</Text>
      <View style={styles.choices}>
        {[1, 2, 3, 4, 5].map((value) => (
          <Chip key={value} label={String(value)} selected={score === value} onPress={() => setScore(value)} />
        ))}
      </View>
      <TextField label="Comment (optional)" value={comment} onChangeText={setComment} multiline />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <Button label="Submit feedback" onPress={() => void submit()} loading={submitting}
        disabledReason={canSubmit ? null : 'Enter the strongest answer, one improvement, and a score.'} />
    </Card>
  );
}

export function MockInterviewFeedbackSummary({ feedback }: { feedback: MockInterviewFeedback }) {
  const styles = useStyles();
  return (
    <View style={styles.feedback}>
      <Text accessibilityRole="header" style={styles.heading}>Private feedback</Text>
      <Text style={styles.label}>Overall score · {feedback.score}/5</Text>
      <Text style={styles.label}>Strongest answer</Text>
      <Text style={styles.body}>{feedback.strongestAnswer}</Text>
      <Text style={styles.label}>One thing to improve</Text>
      <Text style={styles.body}>{feedback.improvement}</Text>
      {feedback.comment ? <Text style={styles.body}>{feedback.comment}</Text> : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  heading: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  label: { color: colors.textMuted, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  body: { color: colors.text, fontSize: fontSizes.md },
  error: { color: colors.danger, fontSize: fontSizes.sm },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  feedback: { gap: spacing.sm },
}));
