import React, { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import Badge from '../src/Badge';
import ConfirmModal from '../src/ConfirmModal';
import T from '../src/T';
import { useAuth } from '../src/AuthContext';
import { useTheme } from '../src/ThemeContext';
import {
  deleteAccount,
  getAccountDeletionImpact,
  type AccountDeletionImpact,
  type DepartureBlocker,
  type TripDeletionAction,
  type TripDeletionImpact,
} from '../src/api';
import { AUTH_LOGIN_HREF, navResetTo } from '../src/authNav';
import {
  departureBlockerMessage,
  positionLabel,
  primaryResolution,
  selectedTripsRequireAcknowledgement,
  TRIP_ACTION_LABELS,
} from '../src/departure';
import { FONTS, RADIUS, SPACING } from '../src/theme';
import {
  Button,
  Card,
  Icon,
  Input,
  Screen,
  SegmentedControl,
  SkeletonCard,
  useToast,
} from '../src/ui';


function BlockerAction({ blocker, tripId }: { blocker: DepartureBlocker; tripId: string }) {
  const router = useRouter();
  const route = blocker.resolution === 'settle_up' || blocker.resolution === 'resolve_payment'
    ? `/trip/${tripId}/settle-up`
    : `/trip/${tripId}?tab=members`;
  const label = blocker.resolution === 'resolve_payment'
    ? 'Resolve payment'
    : blocker.resolution === 'settle_up'
      ? 'Settle up'
      : blocker.resolution === 'delete_trip_first'
        ? 'Delete group first'
        : 'Review membership';
  if (blocker.resolution === 'keep_family' || blocker.resolution === 'none') return null;
  return (
    <Button
      label={label}
      variant="secondary"
      size="sm"
      onPress={() => router.push(route as Href)}
      testID={`deletion-trip-${tripId}-${blocker.resolution}`}
      accessibilityLabel={`${label} for this group`}
    />
  );
}


function TripReviewCard({
  trip,
  action,
  onAction,
}: {
  trip: TripDeletionImpact;
  action: TripDeletionAction;
  onAction: (action: TripDeletionAction) => void;
}) {
  const { colors } = useTheme();
  const segments = trip.available_actions.map((value) => ({
    value,
    label: TRIP_ACTION_LABELS[value],
  }));
  const actionBlockers = trip.blockers.filter((blocker) => blocker.actions.includes(action)
    || (action === 'keep' && blocker.code === 'ledger_reconciliation_required'));
  const resolution = primaryResolution(actionBlockers.length ? actionBlockers : trip.blockers);
  const identityLabel = trip.identity?.type === 'family_member'
    ? `${trip.identity.member_name} in ${trip.identity.family_name}`
    : trip.identity?.member_name ?? 'Identity needs review';
  const showPosition = Number(trip.position ?? 0) !== 0;
  const showFamilyTotal = Number(trip.family_position ?? 0) !== 0;
  const nextOwner = trip.ownership.transfer_required ? trip.ownership.successor?.name : undefined;

  return (
    <Card testID={`deletion-trip-${trip.trip_id}`} style={styles.tripCard}>
      <View style={styles.cardHeading}>
        <View style={styles.flexCopy}>
          <T variant="h3" numberOfLines={2}>{trip.trip_name}</T>
          <T variant="caption" muted>{identityLabel}</T>
        </View>
        <Badge
          label={trip.settled ? 'Settled' : 'Unsettled'}
          color={trip.settled ? colors.success : colors.warning}
          size="status"
        />
      </View>

      {showPosition || showFamilyTotal ? (
        <View style={[styles.positionRow, { borderColor: colors.border }]}>
          {showPosition ? (
            <View style={styles.flexCopy}>
              <T variant="caption" muted>Your position</T>
              <T variant="money" testID={`deletion-trip-${trip.trip_id}-position`}>
                {positionLabel(trip.position, trip.currency)}
              </T>
            </View>
          ) : null}
          {showFamilyTotal ? (
            <View style={showPosition ? [styles.familyTotal, { borderColor: colors.border }] : styles.flexCopy}>
              <T variant="caption" muted>Family total</T>
              <T variant="h4" testID={`deletion-trip-${trip.trip_id}-family-position`}>
                {positionLabel(trip.family_position, trip.currency)}
              </T>
            </View>
          ) : null}
        </View>
      ) : null}

      {trip.unsettled_family_members.length ? (
        <View testID={`deletion-trip-${trip.trip_id}-family-rows`} style={styles.detailStack}>
          <T variant="caption" muted>Unsettled family members</T>
          {trip.unsettled_family_members.map((member) => (
            <View key={member.id} style={styles.compactRow}>
              <T style={styles.flexCopy} numberOfLines={1}>{member.name}</T>
              <T style={styles.numberText} color={colors.warning}>
                {positionLabel(member.position, trip.currency)}
              </T>
            </View>
          ))}
        </View>
      ) : null}

      {nextOwner ? (
        <View style={styles.inlineMessage} testID={`deletion-trip-${trip.trip_id}-ownership`}>
          <Icon name="shield-check" size={17} color={colors.primary} />
          <T variant="caption" style={styles.flexCopy}>{nextOwner} becomes the owner.</T>
        </View>
      ) : null}

      {segments.length > 1 ? (
        <SegmentedControl
          segments={segments}
          value={action}
          onChange={onAction}
          layout="adaptive"
          testIDPrefix={`deletion-trip-${trip.trip_id}-action`}
        />
      ) : null}

      {actionBlockers.length > 0 && resolution ? (
        <View style={styles.inlineMessage}>
          <Icon name="alert" size={16} color={colors.warning} />
          <T variant="caption" muted style={styles.flexCopy}>{departureBlockerMessage(resolution)}</T>
        </View>
      ) : null}
      {resolution ? <BlockerAction blocker={resolution} tripId={trip.trip_id} /> : null}
    </Card>
  );
}


export default function DeleteAccountScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { finalizeAccountDeletion } = useAuth();
  const toast = useToast();
  const [impact, setImpact] = useState<AccountDeletionImpact | null>(null);
  const [actions, setActions] = useState<Record<string, TripDeletionAction>>({});
  const [acknowledged, setAcknowledged] = useState(false);
  const [showGroups, setShowGroups] = useState<boolean | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finalVisible, setFinalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async (asRefresh = false) => {
    if (asRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const next = await getAccountDeletionImpact();
      setImpact(next);
      setActions((current) => Object.fromEntries(next.trips.map((trip) => {
        const selected = current[trip.trip_id];
        return [trip.trip_id, selected && trip.available_actions.includes(selected) ? selected : 'keep'];
      })));
    } catch (reason: any) {
      setError(reason?.message || 'Could not review account deletion.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const needsAcknowledgement = useMemo(
    () => impact ? selectedTripsRequireAcknowledgement(impact.trips, actions) : false,
    [actions, impact],
  );
  const canContinue = !!impact?.account_deletion_allowed
    && confirmation === 'DELETE'
    && (!needsAcknowledgement || acknowledged)
    && !submitting;

  const submitDeletion = useCallback(async () => {
    if (!impact || !canContinue) return;
    setSubmitting(true);
    try {
      await deleteAccount({
        confirmation: 'DELETE',
        acknowledge_unsettled: needsAcknowledgement && acknowledged,
        trip_actions: impact.trips.map((trip) => ({
          trip_id: trip.trip_id,
          action: actions[trip.trip_id] ?? 'keep',
        })),
      });
      try {
        await finalizeAccountDeletion();
      } catch {
        toast.show('Account deleted. Local cleanup will retry when storage is available.', 'error');
      }
      navResetTo(router, AUTH_LOGIN_HREF);
    } catch (reason: any) {
      setFinalVisible(false);
      toast.show(reason?.message || 'Account deletion could not be completed.', 'error');
      if (reason?.status === 409) await load(true);
    } finally {
      setSubmitting(false);
    }
  }, [
    acknowledged, actions, canContinue, finalizeAccountDeletion, impact,
    load, needsAcknowledgement, router, toast,
  ]);

  if (loading && !impact) {
    return (
      <Screen edges={['bottom', 'left', 'right']} testID="delete-account-loading">
        <SkeletonCard count={4} />
      </Screen>
    );
  }

  if (error && !impact) {
    return (
      <Screen edges={['bottom', 'left', 'right']} testID="delete-account-error">
        <Card style={styles.centeredCard}>
          <Icon name="alert" size={28} color={colors.danger} />
          <T variant="h3">Couldn’t load the review</T>
          <T muted style={styles.centeredText}>{error}</T>
          <Button label="Try again" icon="retry" onPress={() => void load()}
            testID="delete-account-retry" />
        </Card>
      </Screen>
    );
  }

  if (!impact) return null;
  const blocker = primaryResolution(impact.blockers);
  const groupsExpanded = showGroups ?? (
    needsAcknowledgement || blocker !== null || impact.trips.some((trip) => trip.ownership.transfer_required)
  );

  return (
    <>
      <Screen
        edges={['bottom', 'left', 'right']}
        testID="delete-account-screen"
        refreshing={refreshing}
        onRefresh={() => void load(true)}
      >
        <T muted>Account deletion is permanent. Shared group history may remain.</T>

        {blocker ? (
          <Card variant="muted" testID="delete-account-blockers" style={styles.summaryCard}>
            <T variant="h4">Resolve first</T>
            <T variant="caption">{blocker.message}</T>
          </Card>
        ) : null}

        {impact.trips.length > 0 ? (
          <>
            <Button
              label={groupsExpanded ? 'Hide groups' : `Review groups (${impact.trips.length})`}
              variant="secondary"
              onPress={() => setShowGroups(!groupsExpanded)}
              testID="delete-account-toggle-groups"
            />
            {groupsExpanded ? impact.trips.map((trip) => (
              <TripReviewCard
                key={trip.trip_id}
                trip={trip}
                action={actions[trip.trip_id] ?? 'keep'}
                onAction={(action) => setActions((current) => ({
                  ...current,
                  [trip.trip_id]: action,
                }))}
              />
            )) : null}
          </>
        ) : null}

        {needsAcknowledgement ? (
          <Pressable
            onPress={() => setAcknowledged((value) => !value)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: acknowledged }}
            accessibilityLabel="Acknowledge retained unsettled group positions"
            testID="delete-account-unsettled-ack"
            style={({ pressed, focused }: any) => [
              styles.acknowledgement,
              { backgroundColor: colors.surface, borderColor: colors.warning },
              pressed && styles.pressed,
              focused && Platform.OS === 'web' && {
                outlineWidth: 2,
                outlineColor: colors.primary,
                outlineStyle: 'solid',
                outlineOffset: 2,
              } as any,
            ]}
          >
            <Icon name={acknowledged ? 'checkbox-on' : 'checkbox-off'} size={23}
              color={acknowledged ? colors.primary : colors.warning} />
            <T style={styles.flexCopy}>Unsettled balances may remain in groups I keep.</T>
          </Pressable>
        ) : null}

        <Card style={styles.confirmCard}>
          <Input
            label="Type DELETE to continue"
            value={confirmation}
            onChangeText={setConfirmation}
            autoCapitalize="characters"
            autoCorrect={false}
            testID="delete-account-confirmation"
            returnKeyType="done"
          />
          <Button
            label="Continue"
            variant="destructive"
            icon="trash"
            fullWidth
            disabled={!canContinue}
            loading={submitting}
            onPress={() => setFinalVisible(true)}
            testID="delete-account-review-final"
          />
        </Card>
      </Screen>

      <ConfirmModal
        visible={finalVisible}
        testID="delete-account-final-modal"
        title="Permanently delete account?"
        onRequestClose={() => !submitting && setFinalVisible(false)}
        actions={[
          {
            label: 'Cancel',
            variant: 'cancel',
            onPress: () => setFinalVisible(false),
            disabled: submitting,
            testID: 'delete-account-final-cancel',
          },
          {
            label: 'Delete account',
            variant: 'destructive',
            onPress: () => void submitDeletion(),
            disabled: submitting,
            testID: 'delete-account-final-confirm',
          },
        ]}
      />
    </>
  );
}


const styles = StyleSheet.create({
  flexCopy: { flex: 1, minWidth: 0 },
  summaryCard: { gap: SPACING.sm },
  tripCard: { gap: SPACING.md },
  cardHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  positionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.md,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: SPACING.md,
  },
  familyTotal: { minWidth: 144, borderLeftWidth: 1, paddingLeft: SPACING.md },
  detailStack: { gap: SPACING.xs },
  compactRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  numberText: { fontFamily: FONTS.number },
  inlineMessage: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  acknowledgement: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
  },
  confirmCard: { gap: SPACING.lg },
  centeredCard: { alignItems: 'center', gap: SPACING.md },
  centeredText: { textAlign: 'center' },
  pressed: { opacity: 0.78 },
});
