import { useCallback } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from 'expo-router';
import type { ReadResult } from './offlineReads';

const RETRY_INTERVAL_MS = 20_000;

/** Recover failed reads only while their page is focused; never retry a financial write. */
export default function useReadRecovery(
  result: Pick<ReadResult<unknown>, 'source' | 'failure' | 'retryAfterMs'>,
  onRetry?: () => unknown | Promise<unknown>,
) {
  const recoverable = result.source === 'cache' || result.failure === 'offline'
    || result.failure === 'server' || result.failure === 'rate_limited';
  const retryDelay = Math.max(RETRY_INTERVAL_MS, result.retryAfterMs ?? 0);

  useFocusEffect(useCallback(() => {
    if (!recoverable || !onRetry) return;
    let active = true;
    let inFlight = false;
    let wasConnected: boolean | undefined;
    const notBefore = Date.now() + (result.retryAfterMs ?? 0);
    const retry = () => {
      if (!active || inFlight || Date.now() < notBefore
        || (AppState.currentState && AppState.currentState !== 'active')) return;
      inFlight = true;
      void Promise.resolve().then(() => { if (active) return onRetry(); })
        .catch(() => {}).finally(() => { inFlight = false; });
    };
    const networkSubscription = NetInfo.addEventListener(state => {
      const connected = state.isConnected === true && state.isInternetReachable !== false;
      // NetInfo emits an initial snapshot on subscription. It is not a reconnection.
      if (wasConnected === false && connected) retry();
      wasConnected = connected;
    });
    const appSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') retry();
    });
    const timer = setInterval(retry, retryDelay);
    return () => {
      active = false;
      networkSubscription();
      appSubscription.remove();
      clearInterval(timer);
    };
  // A new failed response starts its own Retry-After window, even when its delay is unchanged.
  }, [recoverable, onRetry, retryDelay, result]));
}
