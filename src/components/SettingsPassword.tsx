// Lets an authenticated user change their password and enter an Auth verification code if required.

import { useState } from 'react';
import { Text } from 'react-native';

import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { fontSizes } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export function SettingsPassword({ disabledReason }: { disabledReason?: string | null }) {
  const { changePassword, sendPasswordCode } = useAuth();
  const styles = useStyles();
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [codeRequired, setCodeRequired] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reason = disabledReason ?? (busy ? 'Wait for the password request to finish.' : null);

  function close() {
    setEditing(false);
    setCurrent('');
    setNext('');
    setConfirmation('');
    setCodeRequired(false);
    setCode('');
    setError(null);
    setSuccess(null);
  }

  async function save() {
    setSuccess(null);
    const validation = !current ? 'Enter your current password.'
      : next.length < 6 ? 'Use at least 6 characters for your new password.'
      : next === current ? 'Choose a different password.'
      : next !== confirmation ? 'The new passwords need to match.'
      : codeRequired && !code.trim() ? 'Enter the verification code.' : null;
    setError(validation);
    if (validation) return;
    setBusy(true);
    try {
      const result = await changePassword(next, current, code.trim() || undefined);
      if (result === 'changed') {
        close();
        setSuccess('Password changed.');
      } else {
        setCodeRequired(true);
      }
    } catch (err) {
      setError(userFacingMessage(err, 'Could not change your password.'));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await sendPasswordCode();
      setSuccess('Check your email for a verification code.');
    } catch (err) {
      setError(userFacingMessage(err, 'Could not send the verification code.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {editing ? (
        <>
          <TextField label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" editable={!reason} />
          <TextField label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" editable={!reason} />
          <TextField label="Confirm new password" value={confirmation} onChangeText={setConfirmation} secureTextEntry editable={!reason} />
          {codeRequired ? (
            <>
              <Text style={styles.note}>For this session, verify your email before changing your password.</Text>
              <Button label="Send verification code" variant="secondary" disabledReason={reason} onPress={() => void sendCode()} />
              <TextField label="Verification code" value={code} onChangeText={setCode} autoComplete="one-time-code" keyboardType="number-pad" editable={!reason} />
            </>
          ) : null}
          <Button label="Save password" disabledReason={reason} onPress={() => void save()} />
          <Button label="Cancel password change" variant="secondary" disabledReason={reason} onPress={close} />
        </>
      ) : (
        <Button label="Change password" variant="secondary" disabledReason={reason} onPress={() => { setSuccess(null); setEditing(true); }} />
      )}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {success ? <Text accessibilityLiveRegion="polite" style={styles.note}>{success}</Text> : null}
    </>
  );
}

const useStyles = createThemedStyles((colors) => ({
  note: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
