import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '../src/api';
import { useAuth } from '../src/AuthContext';
import { SPACING } from '../src/theme';
import T from '../src/T';
import {
  isValidPassword, PASSWORD_TOO_SHORT_MESSAGE, PASSWORD_MISMATCH_MESSAGE, PASSWORD_HINT_MESSAGE,
} from '../src/validation';
import { FormScreen, Card, Input, Button, useToast } from '../src/ui';

// In-app "change my password" for a signed-in user (Bearer). Sibling to reset-password /
// set-credentials, but proves ownership with the current password instead of an email link.
// Reached from a Profile row; pushed with a header back-button (see app/_layout.tsx).
export default function ChangePassword() {
  const router = useRouter();
  const toast = useToast();
  const { sessionMode, emailFeaturesEnabled } = useAuth();
  const offline = sessionMode === 'offline';
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  // Wrong-current-password comes back from the server (401) and renders under the current field.
  const [currentError, setCurrentError] = useState<string | null>(null);
  const [showNewError, setShowNewError] = useState(false);
  const [showConfirmError, setShowConfirmError] = useState(false);
  const [busy, setBusy] = useState(false);

  const isWeb = Platform.OS === 'web';
  const validLength = isValidPassword(next);
  const passwordsMatch = next === confirm;
  const newError = showNewError && next && !validLength ? PASSWORD_TOO_SHORT_MESSAGE : null;
  const confirmError = showConfirmError && !passwordsMatch ? PASSWORD_MISMATCH_MESSAGE : null;
  const canAttemptUpdate = !!current && !!next && !!confirm && !busy && !offline;

  const submit = async () => {
    if (!canAttemptUpdate) return;
    setShowNewError(true);
    setShowConfirmError(true);
    if (!validLength || !passwordsMatch) return;
    setBusy(true);
    setCurrentError(null);
    try {
      await api('/auth/change-password', {
        method: 'POST', body: { current_password: current, new_password: next },
      });
      toast.show('Password updated', 'success');
      setTimeout(() => router.back(), 700);
    } catch (e: any) {
      if (e.status === 401) setCurrentError(e.message || 'Current password is incorrect');
      else toast.show(e.message || 'Could not update password', 'error');
    } finally { setBusy(false); }
  };

  return (
    <FormScreen>
      <Card style={{ gap: SPACING.md }}>
        <Input
          testID="cp-current"
          label="Current password"
          value={current}
          onChangeText={(v) => { setCurrent(v); setCurrentError(null); }}
          autoCapitalize="none"
          secureTextEntry
          placeholder="Enter current password"
          icon="lock"
          error={currentError}
          focusOnError={!!currentError}
          textContentType="password"
          autoComplete="current-password"
          returnKeyType="next"
        />
        <Input
          testID="cp-new"
          label="New password"
          value={next}
          onChangeText={(value) => {
            setNext(value);
            setShowNewError(false);
            setShowConfirmError(false);
          }}
          autoCapitalize="none"
          secureTextEntry
          placeholder="At least 9 characters"
          icon="lock"
          helper={PASSWORD_HINT_MESSAGE}
          error={newError}
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="next"
        />
        {/* Reserve the caption line on web so a hover error leaves the button in place. */}
        <Input
          testID="cp-confirm"
          label="Confirm new password"
          value={confirm}
          onFocus={() => setShowNewError(true)}
          onChangeText={(value) => {
            setConfirm(value);
            setShowConfirmError(false);
          }}
          autoCapitalize="none"
          secureTextEntry
          placeholder="Re-enter new password"
          icon="lock"
          helper={isWeb ? '\u00A0' : undefined}
          error={confirmError}
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="done"
        />
        <View
          testID="cp-update-action"
          onPointerEnter={isWeb ? (event) => {
            if (event.nativeEvent.pointerType !== 'touch' && canAttemptUpdate && !passwordsMatch) {
              setShowConfirmError(true);
            }
          } : undefined}
        >
          <Button
            label="Update password"
            icon="check"
            onPress={submit}
            loading={busy}
            disabled={!canAttemptUpdate}
            fullWidth
            size="lg"
            testID="cp-submit"
          />
        </View>
      </Card>
      <Card style={{ gap: SPACING.md }}>
        <T variant="h3">Forgot your current password?</T>
        <Button
          label="Reset password by email"
          icon="mail"
          variant="secondary"
          onPress={() => router.push('/(auth)/forgot-password')}
          disabled={offline || emailFeaturesEnabled === false}
          fullWidth
          testID="cp-forgot-password"
        />
        {offline || emailFeaturesEnabled === false ? (
          <T variant="caption" muted>{offline
            ? 'Connect to request a password reset email.'
            : 'Email recovery is paused. Please try again later.'}</T>
        ) : null}
      </Card>
    </FormScreen>
  );
}
