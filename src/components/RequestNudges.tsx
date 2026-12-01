// Renders the compact nudge control and the reviewer’s unread request notices.

import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Card } from '@/components/Card';
import { requestNudgeButton, type RequestNudgeState } from '@/game/requestNudges';
import type { RequestNudgeNotice } from '@/repo/requestNudgesRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export function RequestNudgeButton({ state, ready, onNudge }: {
  state?: RequestNudgeState; ready: boolean; onNudge: () => Promise<void>;
}) {
  const styles = useStyles();
  const [now, setNow] = useState(Date.now);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const display = requestNudgeButton(state, now);

  useEffect(() => {
    if (!state?.lastAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [state?.lastAt]);

  async function nudge() {
    if (sending.current || !ready || display.disabled) return;
    sending.current = true;
    setIsSending(true);
    setError(null);
    try {
      await onNudge();
      setNow(Date.now());
    } catch (error) {
      setError(userFacingMessage(error, 'Could not send the nudge. Try again.'));
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  }

  const disabled = !ready || display.disabled || isSending;
  return (
    <View style={styles.actions}>
      <AccessiblePressable onPress={() => void nudge()} disabled={disabled} accessibilityHint={display.detail ?? undefined}
        style={[styles.button, disabled && styles.disabledButton]}>
        <Text style={[styles.action, disabled && styles.disabledLabel]}>{isSending ? 'Sending…' : display.label}</Text>
      </AccessiblePressable>
      {display.detail ? <Text style={styles.detail} accessibilityLiveRegion="polite">{display.detail}</Text> : null}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

export function RequestNudgeInbox({ notices, onOpen }: { notices: RequestNudgeNotice[]; onOpen: (notice: RequestNudgeNotice) => void }) {
  const styles = useStyles();
  if (!notices.length) return null;
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.heading}>Nudges for you</Text>
      {notices.map((notice) => (
        <AccessiblePressable key={notice.id} onPress={() => onOpen(notice)} accessibilityHint="Opens the review request">
          <Text style={styles.message}>{notice.message}</Text>
        </AccessiblePressable>
      ))}
    </Card>
  );
}

const useStyles = createThemedStyles((colors) => ({
  actions: { alignItems: 'flex-start', gap: spacing.xs },
  button: {
    borderWidth: 1, borderColor: colors.controlBorder, borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt, paddingHorizontal: spacing.md,
  },
  action: { color: colors.text, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  disabledButton: { borderColor: colors.disabledBorder, backgroundColor: colors.disabledSurface },
  disabledLabel: { color: colors.disabledText },
  detail: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
  heading: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  message: { color: colors.text, fontSize: fontSizes.sm },
}));
