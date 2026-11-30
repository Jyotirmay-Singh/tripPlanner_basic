/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import TestRenderer, { act } from 'react-test-renderer';
import useReadRecovery from '../useReadRecovery';
import type { ReadResult } from '../offlineReads';

jest.mock('expo-router', () => {
  const R = require('react');
  return { useFocusEffect: (callback: () => void) => { R.useEffect(callback, [callback]); } };
});

type Result = Pick<ReadResult<unknown>, 'source' | 'failure' | 'retryAfterMs'>;
function Probe({ result, retry }: { result: Result; retry: () => Promise<void> }) {
  useReadRecovery(result, retry);
  return null;
}

let renderer: ReturnType<typeof TestRenderer.create>;
let network: (state: any) => void;
let foreground: (state: any) => void;
let unsubscribe: jest.Mock;
let remove: jest.Mock;
let originalAppState: typeof AppState.currentState;

beforeEach(() => {
  jest.useFakeTimers();
  originalAppState = AppState.currentState;
  AppState.currentState = 'active';
  unsubscribe = jest.fn(); remove = jest.fn();
  jest.spyOn(NetInfo, 'addEventListener').mockImplementation(listener => {
    network = listener;
    listener({ isConnected: true, isInternetReachable: true } as any);
    return unsubscribe;
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    foreground = listener;
    return { remove };
  });
});
afterEach(async () => {
  if (renderer) await act(async () => { renderer.unmount(); });
  AppState.currentState = originalAppState;
  jest.restoreAllMocks(); jest.useRealTimers();
});

async function render(result: Result, retry: () => Promise<void>) {
  await act(async () => { renderer = TestRenderer.create(<Probe result={result} retry={retry} />); });
}

it('retries on actual reconnection and foreground, without looping on NetInfo initial state', async () => {
  const retry = jest.fn().mockResolvedValue(undefined);
  await render({ source: 'unavailable', failure: 'offline' }, retry);
  expect(retry).not.toHaveBeenCalled();
  await act(async () => {
    network({ isConnected: false });
    network({ isConnected: true, isInternetReachable: true });
  });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => { foreground('active'); });
  expect(retry).toHaveBeenCalledTimes(2);
});

it('polls a recovering server and stops all retries after a successful read', async () => {
  const retry = jest.fn().mockResolvedValue(undefined);
  await render({ source: 'unavailable', failure: 'server' }, retry);
  await act(async () => { jest.advanceTimersByTime(20_000); });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => { renderer.update(<Probe result={{ source: 'live' }} retry={retry} />); });
  expect(unsubscribe).toHaveBeenCalled(); expect(remove).toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(60_000); foreground('active'); });
  expect(retry).toHaveBeenCalledTimes(1);
});

it('respects Retry-After and does not overlap in-flight refreshes', async () => {
  let finish!: () => void;
  const retry = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  await render({ source: 'unavailable', failure: 'rate_limited', retryAfterMs: 45_000 }, retry);
  await act(async () => { foreground('active'); jest.advanceTimersByTime(44_999); });
  expect(retry).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(45_000); foreground('active'); });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => { finish(); });
});

it.each(['access', 'other'] as const)('does not automatically retry %s failures', async failure => {
  const retry = jest.fn().mockResolvedValue(undefined);
  await render({ source: 'unavailable', failure }, retry);
  await act(async () => { jest.advanceTimersByTime(60_000); });
  expect(retry).not.toHaveBeenCalled();
});

it('pauses recovery in the background and resumes on foreground', async () => {
  const retry = jest.fn().mockResolvedValue(undefined);
  await render({ source: 'cache', failure: 'offline' }, retry);
  AppState.currentState = 'background';
  await act(async () => { jest.advanceTimersByTime(60_000); });
  expect(retry).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  await act(async () => { foreground('active'); });
  expect(retry).toHaveBeenCalledTimes(1);
});

it('starts a new Retry-After window for each rate-limited response', async () => {
  const retry = jest.fn().mockResolvedValue(undefined);
  await render({ source: 'unavailable', failure: 'rate_limited', retryAfterMs: 45_000 }, retry);
  await act(async () => { jest.advanceTimersByTime(45_000); });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => {
    renderer.update(<Probe result={{ source: 'unavailable', failure: 'rate_limited', retryAfterMs: 45_000 }} retry={retry} />);
  });
  await act(async () => { foreground('active'); jest.advanceTimersByTime(44_999); });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(retry).toHaveBeenCalledTimes(2);
});
