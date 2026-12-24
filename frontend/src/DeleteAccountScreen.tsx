import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Linking, StyleSheet, View } from 'react-native';

import T from './T';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import { getAccountDeletionImpact, type AccountDeletionImpact } from './api';
import { SUPPORT_EMAIL } from './communitySafety';
import { departureBlockerMessage, positionLabel } from './departure';
import { DEFAULT_APP_ORIGIN } from './inviteNavigation';
import { SPACING } from './theme';
import { Button, Card, Icon, Input, Screen } from './ui';

const SUPPORT_REQUEST_URL = `${DEFAULT_APP_ORIGIN}/account-deletion`;

function ReviewResult({ impact }: { impact: AccountDeletionImpact }) {
  const { colors } = useTheme();
  const unsettled = impact.trips.filter((trip) => !trip.settled);
  const pendingPaymentGroups = impact.trips.filter((trip) => trip.active_payment_blocker);
  const hasBlockers = !impact.account_deletion_allowed || impact.blockers.length > 0;
  const hasUnsettled = unsettled.length > 0;
  const heading = hasBlockers
    ? 'What’s blocking deletion'
    : hasUnsettled ? 'Review your balances' : 'No blockers found';

  return (
    <View style={styles.section} testID="delete-account-result">
      <T variant="h4" accessibilityRole="header" accessibilityLiveRegion="polite">
        {heading}
      </T>
      {impact.blockers.map((blocker, index) => (
        <View key={`${blocker.code}-${index}`} style={styles.blocker}>
          <Icon name="alert" size={18} color={colors.warning} />
          <View style={styles.blockerCopy}>
            <T>{blocker.message}</T>
            {blocker.code === 'owner_trip_requires_deletion' ? (
              <T variant="caption" muted>No linked account can take ownership of this group.</T>
            ) : null}
            {blocker.code === 'active_payment_attempt' && pendingPaymentGroups.length > 1
              ? pendingPaymentGroups.map((trip) => <T key={trip.trip_id} variant="caption">{trip.trip_name}</T>)
              : null}
          </View>
        </View>
      ))}
      {hasBlockers && impact.blockers.length === 0 ? (
        <T>Support needs to review your account before it can be deleted.</T>
      ) : null}
      {hasUnsettled ? (
        <View style={styles.section} testID="delete-account-unsettled">
          <T variant="h4" accessibilityRole="header">Unsettled balances</T>
          <T muted>If you keep these groups, tell Support you understand that unsettled balances may remain.</T>
          {unsettled.map((trip) => {
            const reconciliation = trip.blockers.find((blocker) => blocker.code === 'ledger_reconciliation_required');
            return (
              <View key={trip.trip_id} style={[styles.group, { borderColor: colors.border }]}>
                <T variant="h4">{trip.trip_name}</T>
                {trip.position !== null ? (
                  <T>Your position {positionLabel(trip.position, trip.currency)}</T>
                ) : null}
                {trip.family_position !== null ? (
                  <T>Family total {positionLabel(trip.family_position, trip.currency)}</T>
                ) : null}
                {trip.unsettled_family_members.map((member) => (
                  <T key={member.id} variant="caption" muted>
                    {member.name} {positionLabel(member.position, trip.currency)}
                  </T>
                ))}
                {reconciliation ? (
                  <T variant="caption" muted>{departureBlockerMessage(reconciliation)}</T>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {!hasBlockers && !hasUnsettled ? (
        <T muted>Open the Support request page to ask for account deletion.</T>
      ) : null}
    </View>
  );
}

function DeletionReview() {
  const { colors } = useTheme();
  const [confirmation, setConfirmation] = useState('');
  const [checking, setChecking] = useState(false);
  const [impact, setImpact] = useState<AccountDeletionImpact | null>(null);
  const [checkError, setCheckError] = useState(false);
  const [supportLinkFailed, setSupportLinkFailed] = useState(false);
  const pendingCheck = useRef<AbortController | null>(null);

  useEffect(() => () => pendingCheck.current?.abort(), []);

  const checkDeletion = async () => {
    if (confirmation !== 'DELETE' || pendingCheck.current) return;
    const request = new AbortController();
    pendingCheck.current = request;
    Keyboard.dismiss();
    setChecking(true);
    setImpact(null);
    setCheckError(false);
    try {
      const result = await getAccountDeletionImpact(request.signal);
      if (!request.signal.aborted) setImpact(result);
    } catch {
      if (!request.signal.aborted) setCheckError(true);
    } finally {
      pendingCheck.current = null;
      if (!request.signal.aborted) setChecking(false);
    }
  };

  const openSupportRequest = async () => {
    setSupportLinkFailed(false);
    try {
      await Linking.openURL(SUPPORT_REQUEST_URL);
    } catch {
      setSupportLinkFailed(true);
    }
  };

  return (
    <Screen keyboardAware edges={['bottom', 'left', 'right']} testID="delete-account-screen">
      <View style={styles.section}>
        <T>Support verifies and handles account deletion. You can check what to resolve before sending your request.</T>
        <Button
          label="Open Support request page"
          variant="secondary"
          onPress={() => void openSupportRequest()}
          testID="delete-account-support"
        />
        {supportLinkFailed ? (
          <T accessibilityRole="alert" accessibilityLiveRegion="polite" testID="delete-account-support-error">
            The Support page couldn’t open. Email {SUPPORT_EMAIL} from your registered Gmail to request deletion.
          </T>
        ) : null}
      </View>
      <Card style={styles.section}>
        <Input
          label="Type DELETE to continue"
          value={confirmation}
          onChangeText={setConfirmation}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!checking}
          returnKeyType="done"
          testID="delete-account-confirmation"
        />
        <Button
          label="Continue"
          fullWidth
          disabled={confirmation !== 'DELETE' || checking}
          loading={checking}
          onPress={() => void checkDeletion()}
          testID="delete-account-continue"
        />
        {checking ? (
          <T variant="caption" muted accessibilityLiveRegion="polite">Checking your account…</T>
        ) : null}
        {checkError ? (
          <T color={colors.danger} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="delete-account-check-error">
            We couldn’t check your account. Check your connection and tap Continue to try again.
          </T>
        ) : null}
        {impact ? <ReviewResult impact={impact} /> : null}
      </Card>
    </Screen>
  );
}

export default function DeleteAccountScreen() {
  const { user } = useAuth();
  return user ? <DeletionReview key={user.id} /> : null;
}

const styles = StyleSheet.create({
  section: { gap: SPACING.md },
  blocker: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  blockerCopy: { flex: 1, minWidth: 0, gap: SPACING.xs },
  group: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: SPACING.sm, gap: SPACING.xs },
});
