import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/AuthContext';
import { loadDashboardOverview, readFailureTitle, type DashboardOverview, type ReadResult } from '../../src/offlineReads';
import OfflineReadStatus from '../../src/OfflineReadStatus';
import { useTheme } from '../../src/ThemeContext';
import { SPACING, RADIUS } from '../../src/theme';
import T from '../../src/T';
import { compositionLabel } from '../../src/composition';
import { formatTripDates } from '../../src/date';
import UnverifiedBanner from '../../src/UnverifiedBanner';
import TabPageHeader from '../../src/TabPageHeader';
import { summarizeDashboardBalances } from '../../src/dashboardBalances';
import DashboardCurrencyDetails from '../../src/DashboardCurrencyDetails';
import {
  TabScreen, Card, Button, ListRow, EmptyState, AmountText, SkeletonCard, Icon,
} from '../../src/ui';

type Member = { id: string; name: string; kind: 'individual' | 'family'; family_members: string[]; user_id?: string | null; email?: string | null };
type Trip = { id: string; name: string; code: string; start_date?: string; end_date?: string; travel_date?: string; budget?: number; currency: string; members: Member[]; last_activity_at: string };

export default function Dashboard() {
  const { user, sessionMode } = useAuth();
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const router = useRouter();
  const [storedRead, setStoredRead] = useState<{
    accountId: string; result: ReadResult<DashboardOverview<Trip>>;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [currencyDetailsAccount, setCurrencyDetailsAccount] = useState<string | null>(null);
  const loadGeneration = useRef(0);

  const load = useCallback(async (preferCache = false) => {
    const generation = ++loadGeneration.current;
    setRefreshing(true);
    try {
      if (user?.id) {
        const result = await loadDashboardOverview<Trip>(user.id, preferCache);
        if (generation === loadGeneration.current) setStoredRead({ accountId: user.id, result });
      }
    } finally {
      if (generation === loadGeneration.current) {
        setRefreshing(false);
        setLoaded(true);
      }
    }
  }, [user?.id]);

  useFocusEffect(useCallback(() => {
    void load(sessionMode === 'offline');
    return () => { loadGeneration.current += 1; };
  }, [load, sessionMode]));

  const read = storedRead && storedRead.accountId === user?.id ? storedRead.result : null;
  const trips = read?.data?.trips ?? [];
  const { primaryCurrency, primaryBalance, otherCurrencies } = useMemo(
    () => summarizeDashboardBalances(read?.data), [read?.data],
  );
  const hasOtherCurrencies = otherCurrencies.length > 0;
  const detailsOpen = hasOtherCurrencies && currencyDetailsAccount === user?.id;
  useEffect(() => {
    if (currencyDetailsAccount && !detailsOpen) setCurrencyDetailsAccount(null);
  }, [currencyDetailsAccount, detailsOpen]);
  const tripCount = `${trips.length} group${trips.length === 1 ? '' : 's'}`;
  const offlineView = sessionMode === 'offline' || read?.source === 'cache'
    || read?.failure === 'offline' || read?.failure === 'server';
  const stackActions = width <= 360 || fontScale >= 1.3;

  return (
    <TabScreen refreshing={refreshing} onRefresh={load}>
      <TabPageHeader title="Dashboard" />

      <UnverifiedBanner />
      {read ? <OfflineReadStatus result={read} onRetry={load} /> : null}

      <Card variant="primary" padding="lg" radius={RADIUS.xl}>
        <T variant="label" color={colors.primaryText} style={{ opacity: 0.85 }}>Net position</T>
        {!loaded ? (
          <T variant="h3" color={colors.primaryText} style={styles.balanceMessage}>
            Loading balance…
          </T>
        ) : primaryBalance === null ? (
          <T variant="h3" color={colors.primaryText} style={styles.balanceMessage}>
            —
          </T>
        ) : (
          <AmountText
            value={primaryBalance}
            currency={primaryCurrency ?? undefined}
            currencyDisplay="code"
            variant="moneyLg"
            signed={primaryBalance > 0}
            color={colors.primaryText}
            style={styles.balanceAmount}
            testID="dash-net-balance"
          />
        )}
        <T color={colors.primaryText} style={styles.balanceSubtitle}>
          {read?.data ? tripCount : loaded ? 'Connect to refresh your groups' : 'Loading groups…'}
        </T>
        {hasOtherCurrencies && (
          <Pressable accessibilityRole="button" onPress={() => setCurrencyDetailsAccount(user?.id ?? null)}
            testID="dash-more-currencies" style={({ pressed }) => [styles.moreCurrencies, pressed && styles.pressed]}>
            <T variant="caption" color={colors.primaryText} style={styles.moreCurrenciesLabel}>
              View more currencies
            </T>
            <Icon name="chevron-right" color={colors.primaryText} size={16} />
          </Pressable>
        )}
      </Card>

      <View style={[styles.actions, stackActions && styles.actionsStacked]} testID="dash-actions">
        <View style={stackActions ? styles.fullWidthAction : styles.actionButton}>
          <Button label="Create group" icon="plus" onPress={() => router.push('/create-trip')} disabled={offlineView} fullWidth testID="dash-new-trip" />
        </View>
        <View style={stackActions ? styles.fullWidthAction : styles.actionButton}>
          <Button label="Join group" icon="users" variant="secondary" onPress={() => router.push('/join-trip')} disabled={offlineView} fullWidth testID="dash-join-trip" />
        </View>
      </View>

      <T variant="label" muted style={{ marginTop: SPACING.sm }}>Recent groups</T>

      {!loaded ? (
        <SkeletonCard count={3} />
      ) : !read?.data ? (
        <EmptyState icon="alert" title={readFailureTitle(read)}
          body={read?.error || 'Open your groups online to save a copy on this device.'}
          ctaLabel="Retry" ctaIcon="refresh" onCta={load}
          testID="dash-unavailable" />
      ) : trips.length === 0 ? (
        <EmptyState
          icon="ship"
          title={offlineView ? 'No saved groups' : 'No groups yet'}
          body={offlineView ? 'Connect to refresh your group list.'
            : 'Create a group to start tracking and splitting expenses.'}
          ctaLabel={offlineView ? undefined : 'Create group'}
          ctaIcon={offlineView ? undefined : 'plus'}
          onCta={offlineView ? undefined : () => router.push('/create-trip')}
          testID="dash-empty"
        />
      ) : (
        trips.slice(0, 2).map((trip) => (
          <ListRow
            key={trip.id}
            testID={`dash-trip-${trip.id}`}
            icon="briefcase"
            title={trip.name}
            subtitle={`${formatTripDates(trip)} · ${trip.currency} · Code ${trip.code}`}
            meta={compositionLabel(trip.members)}
            onPress={() => router.push(`/trip/${trip.id}`)}
          />
        ))
      )}
      {detailsOpen && (
        <DashboardCurrencyDetails currencies={otherCurrencies} saved={read?.source === 'cache'} refreshing={refreshing}
          onRetry={() => void load()} onClose={() => setCurrencyDetailsAccount(null)}
          onOpenGroup={(id) => {
            setCurrencyDetailsAccount(null);
            router.push(`/trip/${id}`);
          }} />
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  balanceAmount: { marginTop: SPACING.xs, width: '100%', minWidth: 0, textAlign: 'left' },
  balanceMessage: { marginTop: SPACING.sm },
  balanceSubtitle: { opacity: 0.8, marginTop: SPACING.xs },
  moreCurrencies: {
    minHeight: 44, marginTop: SPACING.xs, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
  },
  moreCurrenciesLabel: { flex: 1 },
  pressed: { opacity: 0.75 },
  actions: { flexDirection: 'row', gap: SPACING.sm },
  actionsStacked: { flexDirection: 'column' },
  actionButton: { flex: 1, minWidth: 0 },
  fullWidthAction: { width: '100%' },
});
