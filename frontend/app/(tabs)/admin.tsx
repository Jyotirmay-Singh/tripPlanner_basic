import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import {
  listAdminActivity,
  listAdminMoneyAudit,
  listAdminTrips,
  type AdminAuditEvent,
  type AdminTripSummary,
  type MoneyAuditRecord,
} from '../../src/api';
import { useAuth } from '../../src/AuthContext';
import AdminGroupActions from '../../src/AdminGroupActions';
import { formatMoney } from '../../src/format';
import T from '../../src/T';
import TabPageHeader from '../../src/TabPageHeader';
import { useTheme } from '../../src/ThemeContext';
import { FONTS, RADIUS, SPACING } from '../../src/theme';
import {
  Button,
  Card,
  EmptyState,
  Icon,
  Input,
  SegmentedControl,
  SkeletonCard,
  TabScreen,
} from '../../src/ui';

type AdminView = 'trips' | 'activity' | 'money';

const ADMIN_VIEWS = [
  { value: 'trips' as const, label: 'Groups', icon: 'briefcase' as const },
  { value: 'activity' as const, label: 'Activity', icon: 'document' as const },
  { value: 'money' as const, label: 'Money audit', icon: 'shield' as const },
];

function timestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function groupDate(value?: string | null): string {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString() : 'Unknown';
}

function actionLabel(value: string): string {
  const text = value.replace(/[._]+/g, ' ');
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : 'Recorded action';
}

function auditValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return String(value);
  try { return JSON.stringify(value); } catch { return String(value); }
}

export default function AdminScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const [view, setView] = useState<AdminView>('trips');
  const [query, setQuery] = useState('');
  const [settledQuery, setSettledQuery] = useState('');
  const [trips, setTrips] = useState<AdminTripSummary[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<AdminTripSummary>();
  const [activity, setActivity] = useState<AdminAuditEvent[]>([]);
  const [moneyAudit, setMoneyAudit] = useState<MoneyAuditRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const nextCursorRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSettledQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (append = false) => {
    if (!user?.id || user.is_super_admin !== true) return;
    const cursor = append ? nextCursorRef.current : null;
    if (append && !cursor) return;
    const current = ++generation.current;
    if (append) setLoadingMore(true);
    else {
      nextCursorRef.current = null;
      setNextCursor(null);
      setRefreshing(true);
    }
    setError(null);
    try {
      const page = view === 'trips'
        ? await listAdminTrips({ query: settledQuery, cursor })
        : view === 'activity'
          ? await listAdminActivity({ cursor })
          : await listAdminMoneyAudit({ cursor });
      if (current !== generation.current) return;
      if (view === 'trips') {
        setTrips((existing) => append ? [...existing, ...(page.items as AdminTripSummary[])] : page.items as AdminTripSummary[]);
      } else if (view === 'activity') {
        setActivity((existing) => append ? [...existing, ...(page.items as AdminAuditEvent[])] : page.items as AdminAuditEvent[]);
      } else {
        setMoneyAudit((existing) => append ? [...existing, ...(page.items as MoneyAuditRecord[])] : page.items as MoneyAuditRecord[]);
      }
      setTotal(page.total);
      nextCursorRef.current = page.next_cursor;
      setNextCursor(page.next_cursor);
      setLoaded(true);
    } catch (caught: any) {
      if (current === generation.current) setError(caught?.message || 'Could not load this page.');
    } finally {
      if (current === generation.current) {
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [settledQuery, user?.id, user?.is_super_admin, view]);

  useFocusEffect(useCallback(() => {
    setLoaded(false);
    nextCursorRef.current = null;
    setNextCursor(null);
    void load(false);
    return () => {
      generation.current += 1;
      setSelectedGroup(undefined);
    };
  }, [load]));

  if (user?.is_super_admin !== true) {
    return (
      <TabScreen>
        <TabPageHeader title="Splitora" />
        <EmptyState
          icon="lock"
          title="Page unavailable"
          body="You don’t have access to this page."
          testID="admin-denied"
        />
      </TabScreen>
    );
  }

  const rows = view === 'trips' ? trips : view === 'activity' ? activity : moneyAudit;

  return (
    <TabScreen keyboardAware refreshing={refreshing} onRefresh={() => load(false)} testID="admin-screen">
      <TabPageHeader
        title="Admin"
        action={view === 'trips' ? (
          <Button
            label="Create group"
            icon="plus"
            size="sm"
            onPress={() => router.push('/create-trip')}
            testID="admin-new-trip"
          />
        ) : undefined}
      />

      <Card variant="primary" padding="lg" radius={RADIUS.xl} testID="admin-identity">
        <View style={styles.identityRow}>
          <View style={[styles.identityIcon, { backgroundColor: colors.overlayOnPrimary }]}>
            <Icon name="shield-check" size={24} color={colors.primaryText} />
          </View>
          <View style={styles.flex}>
            <T variant="h3" color={colors.primaryText}>Application admin</T>
            <T color={colors.primaryText} style={styles.identityEmail}>{user.email}</T>
          </View>
        </View>
        <T color={colors.primaryText} style={styles.identityCopy}>
          Review group activity and manage group removal.
        </T>
      </Card>

      <SegmentedControl
        segments={ADMIN_VIEWS}
        value={view}
        onChange={(next) => {
          setView(next);
          nextCursorRef.current = null;
          setNextCursor(null);
          setLoaded(false);
        }}
        testIDPrefix="admin-view"
      />

      {view === 'trips' ? (
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Search group or creator"
          icon="search"
          returnKeyType="search"
          testID="admin-trip-search"
          accessibilityLabel="Search all groups"
        />
      ) : null}

      <View style={styles.sectionHeading}>
        <T variant="label">{view === 'trips' ? 'All groups' : view === 'activity' ? 'Admin activity' : 'Money policy audit'}</T>
        {loaded ? <T variant="caption" muted>{total} total</T> : null}
      </View>

      {!loaded && refreshing ? (
        <SkeletonCard count={4} />
      ) : error && rows.length === 0 ? (
        <Card testID="admin-error">
          <T color={colors.danger}>{error}</T>
          <Button label="Try again" icon="refresh" onPress={() => load(false)} style={styles.retry} />
        </Card>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={view === 'trips' ? 'briefcase' : 'document'}
          title={view === 'trips' ? 'No matching groups' : view === 'activity' ? 'No activity yet' : 'No money audit records yet'}
          body={view === 'trips'
            ? 'Try another group or creator name.'
            : view === 'activity'
              ? 'Privileged changes will appear here after they are completed.'
              : 'API normalizations and whole-unit migration records will appear here.'}
          testID={`admin-${view}-empty`}
        />
      ) : view === 'trips' ? (
        trips.map((trip) => (
          <Card
            key={trip.id}
            onPress={() => setSelectedGroup(trip)}
            accessibilityLabel={`Manage ${trip.name}`}
            testID={`admin-trip-${trip.id}`}
          >
            <View style={styles.recordTop}>
              <View style={[styles.recordIcon, { backgroundColor: colors.surfaceMuted }]}>
                <Icon name="briefcase" size={19} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <T variant="h3" numberOfLines={1}>{trip.name}</T>
                <T variant="caption" muted numberOfLines={1}>
                  Created by {trip.creator_name || 'Unknown'} · {trip.status ? actionLabel(trip.status) : 'Status unavailable'}
                </T>
              </View>
              <Icon name="chevron-right" size={19} color={colors.textMuted} />
            </View>
            <View style={[styles.rule, { backgroundColor: colors.border }]} />
            <T variant="caption" muted>
              Created {groupDate(trip.created_at)} · Last financial activity {groupDate(trip.last_activity_at)}
            </T>
            <View style={styles.metrics}>
              <T variant="caption">{trip.member_count} people</T>
              <T variant="caption">{trip.expense_count} expenses</T>
              {trip.receipt_count != null ? <T variant="caption">{trip.receipt_count} receipt images</T> : null}
              {trip.payment_proof_count != null ? <T variant="caption">{trip.payment_proof_count} payment proofs</T> : null}
              {trip.chat_bucket ? <T variant="caption">{trip.chat_bucket} chat messages</T> : null}
            </View>
          </Card>
        ))
      ) : view === 'activity' ? (
        activity.map((event) => (
          <Card key={event.id} testID={`admin-activity-${event.id}`}>
            <View style={styles.recordTop}>
              <View style={[styles.recordIcon, { backgroundColor: colors.surfaceMuted }]}>
                <Icon name="shield" size={18} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <T style={styles.actionText}>{actionLabel(event.action)}</T>
                <T variant="caption" muted numberOfLines={1}>
                  {event.trip_name || event.trip_id || 'Application'}
                  {event.resource_type ? ` · ${event.resource_type.replace(/_/g, ' ')}` : ''}
                </T>
              </View>
            </View>
            <View style={styles.activityMeta}>
              <T variant="caption" muted>{timestamp(event.created_at)}</T>
              <T variant="caption" muted numberOfLines={1}>{event.actor_email}</T>
            </View>
            {event.changed_fields.length > 0 ? (
              <T variant="caption" muted style={styles.changedFields}>
                Changed: {event.changed_fields.join(', ')}
              </T>
            ) : null}
            {event.reason ? <T variant="caption" muted style={styles.changedFields}>{event.reason}</T> : null}
          </Card>
        ))
      ) : (
        moneyAudit.map((record) => {
          const vector = record.vector || record.adjustment_vector || {};
          return (
            <Card key={`${record.record_type}-${record.id}`} testID={`admin-money-audit-${record.id}`}>
              <View style={styles.recordTop}>
                <View style={[styles.recordIcon, { backgroundColor: colors.surfaceMuted }]}>
                  <Icon name="shield" size={18} color={colors.primary} />
                </View>
                <View style={styles.flex}>
                  <T style={styles.actionText}>{actionLabel(record.record_type)}</T>
                  <T variant="caption" muted>
                    {record.trip_name || record.trip_id || 'Application'} · {record.policy_version}
                  </T>
                </View>
              </View>
              <T variant="caption" muted style={styles.auditTimestamp}>{timestamp(record.created_at)}</T>
              {(record.changes || []).map((change, index) => (
                <View key={`${change.field}-${index}`} style={[styles.auditChange, { borderTopColor: colors.border }]}>
                  <T variant="caption" style={styles.auditField}>
                    {[change.collection, change.document_id, change.field].filter(Boolean).join(' · ')}
                  </T>
                  <T variant="caption" muted>{auditValue(change.before)} → {auditValue(change.after)}</T>
                </View>
              ))}
              {Object.keys(vector).length > 0 ? (
                <View style={[styles.auditChange, { borderTopColor: colors.border }]}>
                  <T variant="caption" style={styles.auditField}>Private adjustment vector</T>
                  {Object.entries(vector).map(([memberId, value]) => (
                    <View key={memberId} style={styles.vectorRow}>
                      <T variant="caption" muted style={styles.flex}>{memberId}</T>
                      <T variant="caption">
                        {formatMoney(Number(value), {
                          currency: record.currency || undefined,
                          signed: true,
                        })}
                      </T>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>
          );
        })
      )}

      {error && rows.length > 0 ? <T color={colors.danger}>{error}</T> : null}
      {nextCursor ? (
        <Button
          label="Load more"
          variant="secondary"
          onPress={() => load(true)}
          loading={loadingMore}
          fullWidth
          testID="admin-load-more"
        />
      ) : null}
      {selectedGroup && (
        <AdminGroupActions key={`${user.id}:${selectedGroup.id}`} group={selectedGroup}
          onClose={() => setSelectedGroup(undefined)} onChanged={() => {
            setSelectedGroup(current => current?.id === selectedGroup.id ? undefined : current);
            void load(false);
          }} />
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  identityIcon: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityEmail: { opacity: 0.82, marginTop: SPACING.xs },
  identityCopy: { opacity: 0.86, marginTop: SPACING.md, maxWidth: 520 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xs,
  },
  recordTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  recordIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: SPACING.md },
  metrics: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.md,
    marginTop: SPACING.sm,
  },
  actionText: { fontFamily: FONTS.bodySemibold },
  activityMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    paddingLeft: 40 + SPACING.md,
  },
  changedFields: { marginTop: SPACING.sm, paddingLeft: 40 + SPACING.md },
  auditTimestamp: { marginTop: SPACING.md, paddingLeft: 40 + SPACING.md },
  auditChange: { marginTop: SPACING.sm, paddingTop: SPACING.sm, borderTopWidth: StyleSheet.hairlineWidth },
  auditField: { fontFamily: FONTS.bodySemibold, marginBottom: SPACING.xs },
  vectorRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: SPACING.sm },
  retry: { marginTop: SPACING.md },
});
