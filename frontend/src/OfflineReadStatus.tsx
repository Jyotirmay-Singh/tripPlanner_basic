import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from './AuthContext';
import ConfirmModal from './ConfirmModal';
import { offlineWritesActive } from './offlineActivation';
import type { ReadResult } from './offlineReads';
import useReadRecovery from './useReadRecovery';
import T from './T';
import { useTheme } from './ThemeContext';
import { RADIUS, SPACING } from './theme';

let dismissed = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getDismissed = () => dismissed;
function setDismissed(value: boolean) {
  if (dismissed === value) return;
  dismissed = value;
  listeners.forEach((listener) => listener());
}

export default function OfflineReadStatus({ result, onRetry }: {
  result: Pick<ReadResult<unknown>, 'source' | 'failure' | 'retryAfterMs'>;
  onRetry?: () => unknown | Promise<unknown>;
}) {
  const { colors } = useTheme();
  const { sessionMode } = useAuth();
  const [showDetails, setShowDetails] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const noticeDismissed = useSyncExternalStore(subscribe, getDismissed, getDismissed);
  const offline = result.failure !== 'access' && (sessionMode === 'offline' || result.source === 'cache'
    || result.failure === 'offline' || result.failure === 'server' || result.failure === 'rate_limited');
  useReadRecovery(result, onRetry);
  const label = result.failure === 'server' ? 'Reconnecting to server'
    : result.failure === 'rate_limited' ? 'Please wait a moment' : "You're offline";

  useEffect(() => {
    if (!offline) setDismissed(false);
  }, [offline]);

  if (!offline || (noticeDismissed && result.source !== 'unavailable')) return null;
  const details = result.source === 'unavailable'
    ? 'Reconnect and retry to load this view. Once it loads, the app can keep a confirmed copy for connection interruptions.'
    : offlineWritesActive()
    ? 'In saved groups, add expenses and refunds or record suggested payments. They show Pending sync and reach others when you reconnect. Foreign-currency entries need approval.'
    : 'You can view groups you opened before. Adding expenses and payments needs a connection.';

  return (
    <>
      <View testID="offline-read-status" style={[
        styles.notice, { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
      ]}>
        <Pressable accessibilityRole="button"
          accessibilityLabel={`${label}. Learn about saved data.`}
          testID="offline-notice-details"
          onPress={() => setShowDetails(true)} style={styles.open}>
          <T variant="caption">{label}</T>
          <T variant="body" muted accessibilityElementsHidden>›</T>
        </Pressable>
        {onRetry ? <Pressable accessibilityRole="button" accessibilityLabel="Retry connection"
          disabled={retrying} testID="offline-notice-retry" style={styles.retry}
          onPress={() => {
            if (retrying) return;
            setRetrying(true);
            void Promise.resolve().then(onRetry).catch(() => {}).finally(() => setRetrying(false));
          }}>
          <T variant="caption">{retrying ? 'Retrying…' : 'Retry'}</T>
        </Pressable> : null}
        {result.source !== 'unavailable' ? <Pressable accessibilityRole="button" accessibilityLabel="Dismiss offline notice"
          testID="offline-notice-dismiss" hitSlop={8}
          onPress={() => setDismissed(true)} style={styles.dismiss}>
          <T variant="body" muted accessibilityElementsHidden>×</T>
        </Pressable> : null}
      </View>
      <ConfirmModal visible={showDetails} title="Offline mode" message={details}
        onRequestClose={() => setShowDetails(false)}
        actions={[{ label: 'Got it', onPress: () => setShowDetails(false) }]}
        testID="offline-notice-modal" />
    </>
  );
}

const styles = StyleSheet.create({
  notice: {
    borderWidth: 1, borderRadius: RADIUS.md, flexDirection: 'row', alignItems: 'center',
  },
  open: {
    flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', paddingLeft: SPACING.md, paddingRight: SPACING.sm,
  },
  dismiss: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  retry: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.sm },
});
