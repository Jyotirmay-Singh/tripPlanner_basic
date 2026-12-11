jest.mock('../../ui/CategoryBadge', () => ({ __esModule: true, default: () => null }));
/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { StyleSheet } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { SPACING } from '../../theme';

const mockPush = jest.fn();
const mockToast = jest.fn();
const mockDiscardPayment = jest.fn();
const mockRetry = jest.fn();
const mockWake = jest.fn();
let mockRows: any[] = [];
let mockAccount = 'account-a';
let mockSessionMode: 'online' | 'offline' = 'online';

jest.mock('expo-router', () => {
  const R = require('react');
  return {
    useRouter: () => ({ push: mockPush }),
    useFocusEffect: (callback: any) => R.useEffect(() => callback(), [callback]),
  };
});
jest.mock('../../AuthContext', () => ({ useAuth: () => ({
  user: { id: mockAccount }, sessionMode: mockSessionMode,
}) }));
jest.mock('../../ThemeContext', () => ({ useTheme: () => ({
  colors: new Proxy({}, { get: () => '#123456' }),
}) }));
jest.mock('../../offlineReads', () => ({ readFailureTitle: () => 'Could not load this view', loadDashboardOverview: async () => ({
  source: 'live', fetchedAt: 100, data: { trips: [], balances: null },
}) }));
jest.mock('../../offlineStore', () => ({ offlineStore: {
  listOutbox: async () => mockRows,
  getSyncMeta: async () => ({ lastSuccessfulRefreshAt: 50 }),
  discardReviewPayment: (...args: any[]) => mockDiscardPayment(...args),
} }));
jest.mock('../../offlineActivation', () => ({ offlineWritesActive: () => true }));
jest.mock('../../offlineExpenses', () => ({
  pendingStatusLabel: (item: { state: string }) => item.state === 'needs_review'
    ? 'Needs review · Pending sync' : 'Pending sync',
  reviewReason: () => 'Your permission changed.',
}));
jest.mock('../../syncWorker', () => ({ syncCoordinator: {
  subscribe: () => () => {}, retry: (...args: any[]) => mockRetry(...args),
  wake: (...args: any[]) => mockWake(...args),
} }));
jest.mock('../../TabPageHeader', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('TabPageHeader', props) };
});
jest.mock('../../TripListCard', () => ({ __esModule: true, default: () => null }));
jest.mock('../../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../../ConfirmModal', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('ConfirmModal', props) };
});
jest.mock('../../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return { TabScreen: stub('TabScreen'), Card: stub('Card'), Button: stub('Button'),
    EmptyState: stub('EmptyState'), SkeletonCard: stub('SkeletonCard'),
    Icon: stub('Icon'), IconButton: stub('IconButton'),
    useToast: () => ({ show: mockToast }) };
});

import Trips from '../../../app/(tabs)/trips';

beforeEach(() => {
  jest.clearAllMocks();
  mockAccount = 'account-a';
  mockSessionMode = 'online';
  mockRows = [{
    clientMutationId: 'expense-1', accountId: 'account-a', tripId: 'lost-trip',
    operation: 'expense_create', state: 'needs_review', queuedAt: Date.now(),
    lastSafeErrorCode: 'permission_lost', payload: { amount: 12 },
  }, {
    clientMutationId: 'payment-1', accountId: 'account-a', tripId: 'lost-trip',
    operation: 'manual_payment_create', state: 'needs_review', queuedAt: Date.now(),
    lastSafeErrorCode: 'permission_lost', payload: {
      from_member_id: 'm1', to_member_id: 'm2', amount: 5, expected_currency: 'INR',
    },
  }];
  mockDiscardPayment.mockImplementation(async () => {
    mockRows = mockRows.filter((row) => row.clientMutationId !== 'payment-1');
  });
  mockRetry.mockResolvedValue(true);
});

it('shows original amounts and distinct named actions while hiding other-account rows', async () => {
  const display = { tripName: 'Goa', memberNames: { m1: 'Asha', m2: 'Meera' } };
  mockRows = [
    { ...mockRows[0], payload: { description: 'Dinner', amount: 100, currency: 'INR' },
      precondition: { display } },
    { ...mockRows[0], clientMutationId: 'refund', payload: { description: 'Taxi refund',
      original_amount: '-20', original_currency: 'USD' }, precondition: { display } },
    { ...mockRows[1], precondition: { display } },
    { ...mockRows[0], clientMutationId: 'b-only', accountId: 'account-b',
      payload: { description: 'B private', amount: 200, currency: 'INR' } },
  ];
  let renderer: any;
  await act(async () => { renderer = TestRenderer.create(<Trips />); });
  const text = renderer.root.findAllByType('T').map((node: any) => node.props.children).join(' ');
  expect(text).toContain('Dinner');
  expect(text).toContain('INR 100');
  expect(text).toContain('USD -20');
  expect(text).toContain('Asha → Meera');
  expect(text).not.toContain('B private');
  expect(renderer.root.findByProps({ testID: 'trips-review-expense-1' }).props.accessibilityLabel)
    .toBe('Review: Dinner, INR 100, Goa');
  expect(renderer.root.findByProps({ testID: 'trips-review-refund' }).props.accessibilityLabel)
    .toBe('Review: Taxi refund, USD -20, Goa');
  expect(renderer.root.findByProps({ testID: 'trips-discard-payment-1' }).props.accessibilityLabel)
    .toBe('Discard pending payment: Asha → Meera, INR 5, Goa');
  mockAccount = 'account-b';
  await act(async () => { renderer.update(<Trips />); });
  const bText = renderer.root.findAllByType('T').map((node: any) => node.props.children).join(' ');
  expect(bText).toContain('B private');
  expect(bText).not.toContain('Dinner');
  expect(renderer.root.findAllByProps({ testID: 'trips-review-refund' })).toHaveLength(0);
});

it('separates review and retry actions for offline expenses and keeps retries specific to their state', async () => {
  mockSessionMode = 'offline';
  const expense = mockRows[0];
  const queued = {
    ...expense, clientMutationId: 'queued', state: 'queued', lastSafeErrorCode: 'network_unavailable',
    nextRetryAt: 200, payload: { description: 'Dinner', amount: 76, currency: 'GBP' },
    precondition: { display: { tripName: 'London' } },
  };
  mockRows = [queued, {
    ...queued, clientMutationId: 'reconciling', state: 'awaiting_reconcile', canonicalResourceId: 'saved-expense',
  }, {
    ...expense, clientMutationId: 'conversion', lastSafeErrorCode: 'conversion_review_needed',
    payload: { description: 'Lunch', original_amount: '877', original_currency: 'SGD' },
  }];

  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(<Trips />); });
  const queue = renderer.root.find((node) => node.props.testID === 'trips-sync-queue');
  expect(StyleSheet.flatten(queue.props.style)).toMatchObject({ gap: SPACING.md });

  const actions = queue.find((node) => node.props.testID === 'trips-pending-actions-queued');
  expect(StyleSheet.flatten(actions.props.style)).toMatchObject({
    marginTop: SPACING.md, gap: SPACING.sm,
  });
  const review = actions.find((node) => node.props.testID === 'trips-review-queued');
  const retry = actions.find((node) => node.props.testID === 'trips-retry-queued');
  expect(review.props).toMatchObject({
    variant: 'primary', fullWidth: true, accessibilityLabel: 'Review: Dinner, GBP 76, London',
  });
  expect(retry.props).toMatchObject({
    variant: 'secondary', fullWidth: true, accessibilityLabel: 'Retry sync: Dinner, GBP 76, London',
  });
  expect(queue.find((node) => node.props.testID === 'trips-review-conversion').props.variant).toBe('primary');
  expect(queue.findAll((node) => node.props.testID === 'trips-retry-conversion')).toHaveLength(0);

  await act(async () => {
    review.props.onPress();
    retry.props.onPress();
    queue.find((node) => node.props.testID === 'trips-retry-reconciling').props.onPress();
  });
  expect(mockPush).toHaveBeenCalledWith('/trip/lost-trip/pending-expense?mutationId=queued');
  expect(mockRetry).toHaveBeenCalledTimes(1);
  expect(mockRetry).toHaveBeenCalledWith('account-a', 'queued');
  expect(mockWake).toHaveBeenCalledTimes(1);
  expect(mockWake).toHaveBeenCalledWith('account-a', 'reconciling');
});

it('keeps orphaned expense and payment reviews accessible and discards payment only after confirmation', async () => {
  let renderer: any;
  await act(async () => { renderer = TestRenderer.create(<Trips />); });
  expect(renderer.root.findByProps({ testID: 'trips-sync-queue' })).toBeTruthy();
  await act(async () => {
    renderer.root.findByProps({ testID: 'trips-review-expense-1' }).props.onPress();
  });
  expect(mockPush).toHaveBeenCalledWith('/trip/lost-trip/pending-expense?mutationId=expense-1');
  const retryPayment = renderer.root.findByProps({ testID: 'trips-retry-payment-1' });
  expect(retryPayment.props).toMatchObject({ label: 'Retry same payment', variant: 'secondary' });
  await act(async () => { retryPayment.props.onPress(); });
  expect(mockRetry).toHaveBeenCalledWith('account-a', 'payment-1');
  await act(async () => {
    renderer.root.findByProps({ testID: 'trips-discard-payment-1' }).props.onPress();
  });
  expect(mockDiscardPayment).not.toHaveBeenCalled();
  const modal = renderer.root.findByType('ConfirmModal' as any);
  expect(modal.props.visible).toBe(true);
  await act(async () => { modal.props.actions[1].onPress(); });
  expect(mockDiscardPayment).toHaveBeenCalledWith('account-a', 'payment-1');
  expect(renderer.root.findAllByProps({ testID: 'trips-pending-payment-1' })).toHaveLength(0);
});
