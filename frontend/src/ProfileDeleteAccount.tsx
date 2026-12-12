import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import T from './T';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import {
  ApiError,
  deleteAccount,
  getAccountDeletionImpact,
  type AccountDeletionImpact,
  type DepartureBlocker,
  type TripDeletionImpact,
} from './api';
import { AUTH_LOGIN_HREF, navResetTo } from './authNav';
import { SPACING } from './theme';
import { Button, Icon, Input, Sheet, useToast } from './ui';

function deletionBlocked(impact: AccountDeletionImpact): boolean {
  return !impact.account_deletion_allowed || impact.blockers.length > 0;
}

function blockerMessage(blocker: Pick<DepartureBlocker, 'code' | 'message'>, trips: TripDeletionImpact[]): string {
  switch (blocker.code) {
    case 'active_payment_attempt': {
      const affectedGroups = trips.filter((trip) => trip.active_payment_blocker).map((trip) => trip.trip_name);
      return affectedGroups.length > 1
        ? `Resolve the pending UPI payments in ${affectedGroups.join(', ')} from Settle up.`
        : `${blocker.message} Open Settle up to resolve it.`;
    }
    case 'owner_trip_requires_deletion':
      return `${blocker.message} To keep the group, link another member who can take ownership.`;
    case 'reviewed_departure_required': {
      const ownsReviewedGroup = trips.some((trip) => trip.reviewed_workflow_required && trip.ownership.is_owner);
      const step = ownsReviewedGroup ? 'Transfer ownership first if you own the group.' : 'Choose Review leaving this group.';
      return `${blocker.message} ${step}`;
    }
    case 'eligibility_changed':
      return `${blocker.message} Ask a group admin or Support to fix your member link.`;
    case 'super_admin_account_protected':
      return 'This administrator account is protected from deletion.';
    default:
      return blocker.message;
  }
}

function failureMessage(error: unknown, deleting: boolean): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Your session expired. Sign out and sign in again to delete your account.';
    if (error.code === 'network' || error.code === 'timeout') {
      return deleting
        ? 'We couldn’t confirm deletion. Check your connection and try again.'
        : 'We couldn’t check your account. Check your connection and try again.';
    }
    switch (error.detailCode) {
      case 'super_admin_account_protected':
      case 'owner_trip_requires_deletion':
      case 'active_payment_attempt':
      case 'reviewed_departure_required':
        return blockerMessage({ code: error.detailCode, message: error.message }, []);
      case 'unsettled_acknowledgement_required':
        return 'Your group balances changed. Try again to review and acknowledge them.';
      case 'eligibility_changed':
        return 'Your account or groups changed. Try again to review them.';
      case 'transactions_unavailable':
        return 'Account deletion is temporarily unavailable. Try again later or contact Support.';
    }
  }
  return deleting
    ? 'We couldn’t confirm deletion. Try again later or contact Support.'
    : 'We couldn’t check your account. Try again later or contact Support.';
}

export default function ProfileDeleteAccount({ offline, onClose }: { offline: boolean; onClose: () => void }) {
  const { finalizeAccountDeletion } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [confirmation, setConfirmation] = useState('');
  const [impact, setImpact] = useState<AccountDeletionImpact | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [phase, setPhase] = useState<'checking' | 'deleting' | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  const unsettled = impact?.trips.filter((trip) => !trip.settled) ?? [];
  const blocked = impact !== null && deletionBlocked(impact);
  const protectedAccount = impact?.blockers.some((blocker) => blocker.code === 'super_admin_account_protected');
  const needsAcknowledgment = !blocked && unsettled.length > 0;
  const canSubmit = !offline && !protectedAccount && confirmation.trim().toLowerCase() === 'delete'
    && (!needsAcknowledgment || acknowledged);

  const close = () => {
    if (pending.current) return;
    Keyboard.dismiss();
    onClose();
  };

  const submit = async () => {
    if (!canSubmit || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    Keyboard.dismiss();
    setPhase('checking');
    setErrorMessage(null);
    let submittingDeletion = false;
    try {
      const latest = await getAccountDeletionImpact(request.signal);
      if (request.signal.aborted) return;
      const unsettledNow = latest.trips.filter((trip) => !trip.settled);
      const previousGroupIds = new Set(unsettled.map((trip) => trip.trip_id));
      const acknowledgmentApplies = acknowledged && unsettledNow.length === previousGroupIds.size
        && unsettledNow.every((trip) => previousGroupIds.has(trip.trip_id));
      setImpact(latest);
      setAcknowledged(acknowledgmentApplies);
      if (deletionBlocked(latest) || (unsettledNow.length > 0 && !acknowledgmentApplies)) return;

      submittingDeletion = true;
      setPhase('deleting');
      await deleteAccount({
        confirmation: 'DELETE',
        acknowledge_unsettled: unsettledNow.length > 0 && acknowledgmentApplies,
        trip_actions: [],
      });

      try {
        await finalizeAccountDeletion();
        toast.show('Account deleted.', 'success');
      } catch {
        // AuthContext handles the cleanup retry and shows the status at sign-in.
      }
      navResetTo(router, AUTH_LOGIN_HREF);
    } catch (error) {
      if (request.signal.aborted) return;
      if (submittingDeletion && error instanceof ApiError && error.status === 409) {
        setPhase('checking');
        setAcknowledged(false);
        try {
          const refreshed = await getAccountDeletionImpact(request.signal);
          if (request.signal.aborted) return;
          setImpact(refreshed);
          if (deletionBlocked(refreshed) || refreshed.trips.some((trip) => !trip.settled)) return;
        } catch {
          // Use the original write error if the follow-up check fails.
        }
      }
      if (!request.signal.aborted) setErrorMessage(failureMessage(error, submittingDeletion));
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setPhase(null);
    }
  };

  return (
    <Sheet
      visible
      title="Delete Account"
      onClose={close}
      closeLabel="Close account deletion"
      testID="profile-delete-account-dialog"
      trapFocus
      restrainedMotion
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <T muted>This permanently deletes your account and unsynced changes on this device. Shared group history may remain.</T>
        {offline ? (
          <T accessibilityRole="alert" color={colors.danger}>Reconnect to the internet to delete your account.</T>
        ) : null}
        {blocked && impact ? (
          <View style={styles.details} testID="profile-deletion-blockers">
            <T variant="h4" accessibilityRole="header">Deletion blocked</T>
            {impact.blockers.length ? impact.blockers.map((blocker, index) => (
              <T
                key={`${blocker.code}-${index}`}
                variant="caption"
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                {blockerMessage(blocker, impact.trips)}
              </T>
            )) : (
              <T variant="caption" accessibilityRole="alert" accessibilityLiveRegion="polite">
                Contact Support to review your account for deletion.
              </T>
            )}
          </View>
        ) : null}
        {needsAcknowledgment ? (
          <View style={styles.details}>
            <T variant="h4" accessibilityRole="header">Unsettled balances</T>
            <T variant="caption" accessibilityLiveRegion="polite">
              Balances may remain in {unsettled.map((trip) => trip.trip_name).join(', ')}.
            </T>
            <Pressable
              style={styles.checkbox}
              testID="profile-deletion-acknowledge"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: acknowledged, disabled: phase !== null }}
              disabled={phase !== null}
              onPress={() => setAcknowledged((checked) => !checked)}
            >
              <Icon name={acknowledged ? 'checkbox-on' : 'checkbox-off'} size={24} color={colors.primary} />
              <T style={styles.checkboxLabel}>I understand that these balances may remain.</T>
            </Pressable>
          </View>
        ) : null}
        {errorMessage ? (
          <T variant="caption" color={colors.danger} accessibilityRole="alert" accessibilityLiveRegion="polite"
            testID="profile-deletion-error">
            {errorMessage}
          </T>
        ) : null}
        {!protectedAccount ? (
          <>
            <Input
              label="Type delete to confirm"
              value={confirmation}
              onChangeText={setConfirmation}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="done"
              editable={!offline && phase === null}
              testID="profile-deletion-confirmation"
            />
            <Button
              label="Delete Account"
              variant="destructive"
              fullWidth
              loading={phase !== null}
              disabled={!canSubmit}
              onPress={() => void submit()}
              testID="profile-deletion-submit"
            />
          </>
        ) : null}
        {phase ? (
          <T variant="caption" muted accessibilityLiveRegion="polite">
            {phase === 'checking' ? 'Checking your account…' : 'Deleting your account…'}
          </T>
        ) : null}
        <Button label="Cancel" variant="secondary" fullWidth onPress={close} disabled={phase !== null}
          testID="profile-deletion-cancel" />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexShrink: 1 },
  content: { gap: SPACING.md, paddingBottom: SPACING.xs },
  details: { gap: SPACING.xs },
  checkbox: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 44 },
  checkboxLabel: { flex: 1 },
});
