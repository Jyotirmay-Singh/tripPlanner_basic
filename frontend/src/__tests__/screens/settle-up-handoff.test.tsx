/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';

const mockApi = jest.fn();
const mockListPayments = jest.fn();
const mockListAttempts = jest.fn();
const mockUpdateAttemptRecipient = jest.fn();
const mockGetReviewOptions = jest.fn();
const mockListPendingPayments = jest.fn();
const mockMakePaymentOutboxItem = jest.fn();
const mockCapturePayment = jest.fn();
const mockRouterPush = jest.fn();
const mockToast = jest.fn();
let mockCaptureEnabled = false;
let mockSessionMode: 'online' | 'offline' = 'online';
let mockReviewId: string | undefined;
let mockAttemptId: string | undefined;
let mockUser = { id: 'payer-user', is_super_admin: false };
const mountedPages: any[] = [];

afterEach(() => {
  act(() => { mountedPages.splice(0).forEach(page => page.unmount()); });
});

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'trip-1', reviewId: mockReviewId, paymentAttemptId: mockAttemptId }),
  useRouter: () => ({ push: mockRouterPush, replace: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const R = require('react');
    R.useEffect(callback, [callback]);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 30, left: 0 }),
}));

jest.mock('../../api', () => ({
  readExpenses: jest.fn(async (id: string) => ({ items: await require('../../api').api(`/trips/${id}/expenses`), complete: true })),

  api: (...args: unknown[]) => mockApi(...args),
  listPayments: (...args: unknown[]) => mockListPayments(...args),
  listPaymentAttempts: (...args: unknown[]) => mockListAttempts(...args),
  updatePaymentAttemptRecipient: (...args: unknown[]) => mockUpdateAttemptRecipient(...args),
  getPaymentAttemptReviewOptions: (...args: unknown[]) => mockGetReviewOptions(...args),
  recordPayment: jest.fn(),
  editPayment: jest.fn(),
  deletePayment: jest.fn(),
}));

jest.mock('../../AuthContext', () => ({ useAuth: () => ({ user: mockUser, sessionMode: mockSessionMode }) }));
jest.mock('../../offlineStore', () => ({ offlineStore: {
  getPaymentProtocolVersion: jest.fn(async () => 1),
  putTripReadBundle: jest.fn(async () => {}),
} }));
jest.mock('../../offlinePayments', () => ({
  paymentCaptureActive: () => mockCaptureEnabled,
  listPendingPayments: (...args: unknown[]) => mockListPendingPayments(...args),
  makePaymentOutboxItem: (...args: unknown[]) => mockMakePaymentOutboxItem(...args),
  capturePayment: (...args: unknown[]) => mockCapturePayment(...args),
}));
jest.mock('../../syncWorker', () => ({ syncCoordinator: { subscribe: () => () => {} } }));
jest.mock('../../ThemeContext', () => ({
  useTheme: () => ({ colors: new Proxy({}, { get: () => '#123456' }) }),
}));
jest.mock('../../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../../ConfirmModal', () => ({
  __esModule: true,
  default: (props: any) => require('react').createElement('ConfirmModal', props),
}));
jest.mock('../../UpiPaymentSheet', () => ({
  __esModule: true,
  default: (props: any) => require('react').createElement('UpiPaymentSheet', props),
}));
jest.mock('../../ReviewedSettlementHub', () => ({
  __esModule: true,
  default: (props: any) => require('react').createElement('ReviewedSettlementHub', props),
}));
jest.mock('../../ui/Sheet', () => ({
  __esModule: true,
  default: (props: any) => require('react').createElement('Sheet', props, props.children),
}));
jest.mock('../../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return {
    __esModule: true,
    Screen: stub('Screen'),
    Card: stub('Card'),
    Button: stub('Button'),
    Icon: stub('Icon'),
    IconButton: stub('IconButton'),
    Input: stub('Input'),
    EmptyState: stub('EmptyState'),
    AmountText: stub('AmountText'),
    SkeletonCard: stub('SkeletonCard'),
    useToast: () => ({ show: mockToast }),
  };
});

import SettleUp from '../../../app/trip/[id]/settle-up';

it.each([1, 1.3])('keeps named rejected pending cards and full actions reachable at scale %s', async (fontScale) => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 640, scale: 1, fontScale });
  mockListPendingPayments.mockResolvedValue([{
    clientMutationId: 'saved-payment', accountId: 'recipient-user', tripId: 'trip-1',
    operation: 'manual_payment_create', state: 'needs_review', lastSafeErrorCode: 'invalid_write',
    precondition: { display: { tripName: 'Coast', memberNames: { payer: 'Asha', recipient: 'Meera' } } },
    payload: { from_member_id: 'payer', to_member_id: 'recipient', amount: 20, expected_currency: 'INR' },
  }]);
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false });
  const card = hosts(renderer, 'payment-pending-saved-payment')[0];
  const text = card.findAllByType('T').map((node: any) => node.props.children).flat().join(' ');
  expect(text).toContain('Asha');
  expect(text).toContain('Meera');
  expect(text).toContain('₹20');
  const top = card.findAll((node: any) =>
    StyleSheet.flatten(node.props.style)?.flexDirection === 'row'
    && node.findAllByType('T').some((child: any) => child.props.children === '₹20'));
  expect(top.length).toBeGreaterThan(0);
  const review = interactive(renderer, 'payment-review-saved-payment');
  expect(review.props.accessibilityLabel).toBe('Review: Asha → Meera, INR 20, Coast');
  expect(review.props.fullWidth).toBe(true);
  act(() => review.props.onPress());
  expect(mockRouterPush).toHaveBeenCalledWith('/trip/trip-1/pending-payment?mutationId=saved-payment');
  jest.restoreAllMocks();
});

const members = [
  { id: 'payer', name: 'Payer Person', kind: 'individual', user_id: 'payer-user' },
  { id: 'recipient', name: 'Recipient Person', kind: 'individual', user_id: 'recipient-user' },
  { id: 'admin-member', name: 'Admin Person', kind: 'individual', user_id: 'admin-user' },
];
const balance = {
  currency: 'INR',
  net: { payer: -50, recipient: 50, 'admin-member': 0 },
  members,
  transfers: [{ from_member_id: 'payer', to_member_id: 'recipient', amount: 50 }],
};
const trip = {
  id: 'trip-1',
  name: 'Goa Weekend',
  currency: 'INR',
  owner_id: 'owner-user',
  admin_ids: ['owner-user', 'admin-user'],
  user_ids: ['owner-user', 'admin-user', 'payer-user', 'recipient-user'],
  members,
};

async function mountAs(
  user: typeof mockUser,
  options: { attempts?: any[]; payments?: any[]; attemptsError?: boolean; balances?: any; trip?: any } = {},
) {
  mockUser = user;
  mockListPayments.mockResolvedValue(options.payments ?? []);
  mockListAttempts.mockImplementation(() => options.attemptsError
    ? Promise.reject(new Error('offline')) : Promise.resolve(options.attempts ?? []));
  mockApi.mockImplementation((path: string) => (
    path.endsWith('/balances') ? Promise.resolve(options.balances ?? balance)
      : path.endsWith('/expenses') ? Promise.resolve([])
        : path.endsWith('/spend-summary') ? Promise.resolve({ total: 0, count: 0, entities: [] })
          : path.endsWith('/payments') ? Promise.resolve(options.payments ?? [])
            : Promise.resolve(options.trip ?? trip)
  ));
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(<SettleUp />);
    await Promise.resolve();
    await Promise.resolve();
  });
  mountedPages.push(renderer);
  return renderer;
}

const hosts = (renderer: any, testID: string) => (
  renderer.root.findAll(
    (item: any) => typeof item.type === 'string' && item.props?.testID === testID,
  )
);
const interactive = (renderer: any, testID: string) => (
  renderer.root.find((item: any) => item.props?.testID === testID && typeof item.props.onPress === 'function')
);
const closeDialog = (renderer: any) => hosts(renderer, 'payment-attempt-close-dialog')[0];
const submitClose = (renderer: any) => closeDialog(renderer).props.actions.find(
  (action: { testID?: string }) => action.testID === 'payment-attempt-close-submit',
);
const openReview = (renderer: any) => act(async () => {
  interactive(renderer, 'payment-attempt-review-attempt-1').props.onPress();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockCaptureEnabled = false;
  mockSessionMode = 'online';
  mockReviewId = undefined;
  mockAttemptId = undefined;
  mockGetReviewOptions.mockResolvedValue({
    current_payable: '0', currency: 'INR', can_confirm: false,
    matching_payment_exists: false, candidates: [],
  });
  mockListPendingPayments.mockResolvedValue([]);
  mockCapturePayment.mockResolvedValue(undefined);
});

const attempt = (overrides: Record<string, unknown> = {}) => ({
  id: 'attempt-1',
  quote_id: 'quote-1',
  trip_id: 'trip-1',
  from_member_id: 'payer',
  to_member_id: 'recipient',
  initiating_payer_user_id: 'payer-user',
  selected_recipient_person_id: 'recipient',
  selected_recipient_user_id: 'recipient-user',
  from_name_snapshot: 'Payer Person',
  to_name_snapshot: 'Recipient Person',
  selected_recipient_name_snapshot: 'Recipient Person',
  source_amount: '50.00',
  source_currency: 'INR',
  amount_paise: 5000,
  inr_amount: '50.00',
  currency: 'INR',
  posted_amount: null,
  posted_currency: 'INR',
  transaction_reference: null,
  status: 'initiated',
  reason: null,
  initiated_at: '2026-09-11T10:00:00+00:00',
  updated_at: '2026-09-11T10:00:00+00:00',
  expires_at: '2026-09-12T10:00:00+00:00',
  ...overrides,
});

it.each([true, false])('labels the selected repayment mode when simplification is %s', async (enabled) => {
  const renderer = await mountAs({ id: 'payer-user', is_super_admin: false }, {
    trip: { ...trip, simplify_debts: enabled },
    balances: { ...balance, settlement_projection: { enabled: true, settlement_mode: enabled ? 'simplified' : 'direct' } },
  });
  const text = renderer.root.findAllByType('T').map((node: any) => node.props.children).flat().join(' ');
  expect(text).toContain(enabled ? 'Simplified debts' : 'Direct repayment plan');
  expect(hosts(renderer, 'upi-pay-0')).toHaveLength(1);
  act(() => renderer.unmount());
});

it('waits for balances before displaying a settlement mode', async () => {
  const loader = jest.spyOn(require('../../offlineReads'), 'loadTripReadBundle').mockResolvedValue({
    data: null, source: 'unavailable', fetchedAt: null,
  });
  try {
    const renderer = await mountAs({ id: 'payer-user', is_super_admin: false });
    expect(hosts(renderer, 'settlement-mode')).toHaveLength(0);
    act(() => renderer.unmount());
  } finally { loader.mockRestore(); }
});

it('shows Pay via UPI only to the linked payer and opens the focused handoff sheet', async () => {
  const renderer = await mountAs({ id: 'payer-user', is_super_admin: false });

  expect(hosts(renderer, 'upi-pay-0')).toHaveLength(1);
  expect(hosts(renderer, 'record-payment-0')).toHaveLength(0);
  await act(async () => { interactive(renderer, 'upi-pay-0').props.onPress(); });
  expect(renderer.root.findAllByType('UpiPaymentSheet')).toHaveLength(1);
});

it('shows saved manual-payment history without UPI details or money actions offline', async () => {
  const reads = require('../../offlineReads');
  const payment = { id: 'payment-1', from_member_id: 'payer', to_member_id: 'recipient',
    amount: 50, created_at: '2026-09-11T10:00:00+00:00', note: 'Cash' };
  const loader = jest.spyOn(reads, 'loadTripReadBundle').mockResolvedValue({
    data: { trip, expenses: [], balances: balance,
      spend: { total: 0, count: 0, entities: [] }, payments: [payment] },
    source: 'cache', fetchedAt: 1_700_000_000_000,
  });
  try {
    const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false },
      { attemptsError: true });
    expect(hosts(renderer, 'payment-history-payment-1')).toHaveLength(1);
    expect(hosts(renderer, 'record-payment-0')).toHaveLength(0);
    expect(hosts(renderer, 'payment-edit-payment-1')).toHaveLength(0);
    expect(hosts(renderer, 'upi-pay-0')).toHaveLength(0);
  } finally {
    loader.mockRestore();
  }
});

it('queues a partial manual record from a cached pair and keeps confirmed balances unchanged', async () => {
  mockCaptureEnabled = true;
  mockSessionMode = 'offline';
  const reads = require('../../offlineReads');
  const loader = jest.spyOn(reads, 'loadTripReadBundle').mockResolvedValue({
    data: { trip, expenses: [], balances: balance,
      spend: { total: 0, count: 0, entities: [] }, payments: [] },
    source: 'cache', fetchedAt: 1_700_000_000_000,
  });
  const queued = { clientMutationId: 'queued-id', accountId: 'recipient-user', tripId: 'trip-1',
    operation: 'manual_payment_create', state: 'queued', queuedAt: 1_700_000_000_001,
    payload: { from_member_id: 'payer', to_member_id: 'recipient', amount: 20,
      expected_payable: 50, expected_currency: 'INR' },
    lastSafeErrorCode: null, canonicalResourceId: null };
  mockMakePaymentOutboxItem.mockReturnValue(queued);
  mockListPendingPayments.mockResolvedValueOnce([]).mockResolvedValue([queued]);
  try {
    const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false });
    expect(hosts(renderer, 'record-payment-0')).toHaveLength(1);
    expect(hosts(renderer, 'upi-pay-0')).toHaveLength(0);
    await act(async () => { interactive(renderer, 'record-payment-0').props.onPress(); });
    const amountModal = renderer.root.find((item: any) =>
      typeof item.type === 'function' && item.type.name === 'AmountModal');
    await act(async () => { amountModal.props.onSubmit(20, 'Cash'); });
    const confirm = renderer.root.findAllByType('ConfirmModal')
      .find((modal: any) => modal.props.visible && modal.props.message.includes('already paid'))!;
    expect(confirm.props.message).toContain('already paid');
    await act(async () => {
      confirm.props.actions[1].onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockMakePaymentOutboxItem).toHaveBeenCalledWith('recipient-user', trip, balance,
      balance.transfers[0], 20, 'Cash', 1_700_000_000_000,
      undefined, undefined, false);
    expect(mockCapturePayment).toHaveBeenCalledWith(queued, undefined);
    expect(hosts(renderer, 'payment-pending-queued-id')).toHaveLength(1);
    expect(hosts(renderer, 'payment-history-queued-id')).toHaveLength(0);
    expect(hosts(renderer, 'payable-0')).toHaveLength(1);
  } finally {
    loader.mockRestore();
  }
});

it('does not offer cached recording to the payer when payment capture is enabled', async () => {
  mockCaptureEnabled = true;
  mockSessionMode = 'offline';
  const reads = require('../../offlineReads');
  const loader = jest.spyOn(reads, 'loadTripReadBundle').mockResolvedValue({
    data: { trip, expenses: [], balances: balance,
      spend: { total: 0, count: 0, entities: [] }, payments: [] },
    source: 'cache', fetchedAt: 1_700_000_000_000,
  });
  try {
    const renderer = await mountAs({ id: 'payer-user', is_super_admin: false });
    expect(hosts(renderer, 'record-payment-0')).toHaveLength(0);
    expect(hosts(renderer, 'upi-pay-0')).toHaveLength(0);
  } finally { loader.mockRestore(); }
});

it('does not fall back to an immediate record if the queued payment protocol is unavailable', async () => {
  mockCaptureEnabled = true;
  const store = require('../../offlineStore').offlineStore;
  store.getPaymentProtocolVersion.mockResolvedValueOnce(0);
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false });
  expect(hosts(renderer, 'record-payment-0')).toHaveLength(0);
});

it('restores the payment form after a failed local save and preserves the selected facts', async () => {
  mockCaptureEnabled = true;
  const queued = { clientMutationId: 'queued-id', accountId: 'recipient-user', tripId: 'trip-1',
    operation: 'manual_payment_create', state: 'queued', payload: { amount: 20 } };
  mockMakePaymentOutboxItem.mockReturnValue(queued);
  mockCapturePayment.mockRejectedValueOnce(new Error('disk full'));
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false });
  await act(async () => { interactive(renderer, 'record-payment-0').props.onPress(); });
  const amountModal = renderer.root.find((entry: any) =>
    typeof entry.type === 'function' && entry.type.name === 'AmountModal');
  await act(async () => { amountModal.props.onSubmit(20, 'Cash'); });
  const confirm = renderer.root.findByType('ConfirmModal');
  await act(async () => { confirm.props.actions[1].onPress(); await Promise.resolve(); });
  const restored = renderer.root.find((entry: any) =>
    typeof entry.type === 'function' && entry.type.name === 'AmountModal');
  expect(restored.props.initial).toBe(20);
  expect(restored.props.max).toBe(50);
  expect(restored.props.initialNote).toBe('Cash');
  expect(mockMakePaymentOutboxItem).toHaveBeenCalledTimes(1);
  await act(async () => { restored.props.onSubmit(20, 'Cash'); });
  expect(mockMakePaymentOutboxItem.mock.calls[1][7]).toBe('queued-id');
});

it('uses an explicit new record when replacing a rejected pending payment', async () => {
  mockCaptureEnabled = true;
  mockReviewId = 'old-id';
  const old = { clientMutationId: 'old-id', accountId: 'recipient-user', tripId: 'trip-1',
    operation: 'manual_payment_create', state: 'needs_review',
    lastSafeErrorCode: 'payment_recommendation_changed', queuedAt: 1_700_000_000_000,
    payload: { from_member_id: 'payer', to_member_id: 'recipient', amount: 20,
      note: 'Cash', expected_payable: 50, expected_currency: 'INR' } };
  const next = { ...old, clientMutationId: 'new-id', state: 'queued' };
  mockListPendingPayments.mockResolvedValue([old]);
  mockMakePaymentOutboxItem.mockReturnValue(next);
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false });
  await act(async () => { interactive(renderer, 'record-payment-0').props.onPress(); });
  const amountModal = renderer.root.find((entry: any) =>
    typeof entry.type === 'function' && entry.type.name === 'AmountModal');
  expect(amountModal.props.initial).toBe(20);
  expect(amountModal.props.initialNote).toBe('Cash');
  await act(async () => { amountModal.props.onSubmit(20, 'Cash'); });
  const confirm = renderer.root.findByType('ConfirmModal');
  expect(confirm.props.message).toContain('to Recipient Person');
  await act(async () => { confirm.props.actions[1].onPress(); await Promise.resolve(); });
  expect(mockCapturePayment).toHaveBeenCalledWith(next, 'old-id');
});

it('renames the receiver action to Record payment and hides payer handoff', async () => {
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false });

  expect(hosts(renderer, 'upi-pay-0')).toHaveLength(0);
  expect(hosts(renderer, 'record-payment-0')).toHaveLength(1);
  const labels = renderer.root.findAllByType('Button').map((item: any) => item.props.label);
  expect(labels).toContain('Record payment');
  expect(labels).not.toContain('Settle up');
});

it('lets an unrelated admin record but not initiate the payer handoff', async () => {
  const renderer = await mountAs({ id: 'admin-user', is_super_admin: false });

  expect(hosts(renderer, 'upi-pay-0')).toHaveLength(0);
  expect(hosts(renderer, 'record-payment-0')).toHaveLength(1);
});

it('disables duplicate UPI handoff and resurfaces the initiating payer decision', async () => {
  const renderer = await mountAs(
    { id: 'payer-user', is_super_admin: false },
    { attempts: [attempt()] },
  );

  expect(hosts(renderer, 'upi-pay-0')[0].props.disabled).toBe(true);
  expect(hosts(renderer, 'payment-attempt-resume-attempt-1')).toHaveLength(1);
  await act(async () => {
    interactive(renderer, 'payment-attempt-resume-attempt-1').props.onPress();
  });
  const sheet = renderer.root.findByType('UpiPaymentSheet');
  expect(sheet.props.initialAttempt.id).toBe('attempt-1');
});

it('shows recipient confirmation and non-receipt actions', async () => {
  const awaiting = attempt({ status: 'awaiting_confirmation' });
  mockUpdateAttemptRecipient.mockResolvedValue({
    ...awaiting, status: 'needs_review', reason: 'recipient_reported_not_received',
  });
  const renderer = await mountAs(
    { id: 'recipient-user', is_super_admin: false },
    { attempts: [awaiting] },
  );

  expect(hosts(renderer, 'payment-attempt-confirm-attempt-1')).toHaveLength(1);
  expect(hosts(renderer, 'payment-attempt-not-received-attempt-1')).toHaveLength(1);
  await act(async () => {
    interactive(renderer, 'payment-attempt-not-received-attempt-1').props.onPress();
    await Promise.resolve();
  });
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledWith(
    'trip-1', 'attempt-1', { action: 'report_not_received' },
  );
});

it.each(['recipient-user', 'admin-user'])('requires a closing reason from %s and updates the activity card', async viewerId => {
  const needsReview = attempt({
    status: 'needs_review', reason: 'no_current_payable', inr_amount: '8',
  });
  mockUpdateAttemptRecipient.mockResolvedValue({ ...needsReview, status: 'closed' });
  const renderer = await mountAs(
    { id: viewerId, is_super_admin: false },
    { attempts: [needsReview] },
  );

  expect(hosts(renderer, 'payment-attempt-review-attempt-1')).toHaveLength(1);
  await openReview(renderer);
  expect(hosts(renderer, 'payment-review-confirm')).toHaveLength(0);
  act(() => interactive(renderer, 'payment-review-close').props.onPress());
  expect(submitClose(renderer).disabled).toBe(true);
  act(() => closeDialog(renderer).props.textInput.onChangeText('   '));
  expect(submitClose(renderer).disabled).toBe(true);
  act(() => submitClose(renderer).onPress());
  expect(mockUpdateAttemptRecipient).not.toHaveBeenCalled();

  act(() => closeDialog(renderer).props.textInput.onChangeText('  Already recorded separately  '));
  expect(submitClose(renderer).disabled).toBe(false);
  await act(async () => {
    submitClose(renderer).onPress();
    submitClose(renderer).onPress();
  });
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledTimes(1);
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledWith(
    'trip-1', 'attempt-1', { action: 'close_review', reason: 'Already recorded separately' },
  );
  expect(closeDialog(renderer)).toBeUndefined();
  expect(hosts(renderer, 'payment-attempt-review-attempt-1')).toHaveLength(0);
  expect(renderer.root.findAllByType('T').map((item: any) => item.props.children)).toContain('Review closed');
});

it('keeps the reason available to resubmit after a failed close request', async () => {
  const needsReview = attempt({ status: 'needs_review', reason: 'no_current_payable' });
  mockUpdateAttemptRecipient.mockRejectedValueOnce(new Error('Connection interrupted'))
    .mockResolvedValueOnce({ ...needsReview, status: 'closed' });
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false }, { attempts: [needsReview] });

  await openReview(renderer);
  act(() => interactive(renderer, 'payment-review-close').props.onPress());
  act(() => closeDialog(renderer).props.textInput.onChangeText('Already recorded separately'));
  await act(async () => { submitClose(renderer).onPress(); });
  expect(closeDialog(renderer).props.message).toBe('Connection interrupted');
  expect(closeDialog(renderer).props.textInput.value).toBe('Already recorded separately');
  expect(submitClose(renderer).disabled).toBe(false);

  await act(async () => { submitClose(renderer).onPress(); });
  expect(mockUpdateAttemptRecipient).toHaveBeenLastCalledWith(
    'trip-1', 'attempt-1', { action: 'close_review', reason: 'Already recorded separately' },
  );
  expect(closeDialog(renderer)).toBeUndefined();
});

it('refreshes review options when confirmation finds the payable has gone to zero', async () => {
  const needsReview = attempt({ status: 'needs_review', reason: 'no_current_payable', inr_amount: '8' });
  const squareBalance = { ...balance, net: { payer: 0, recipient: 0, 'admin-member': 0 }, transfers: [] };
  mockUpdateAttemptRecipient.mockResolvedValue(needsReview);
  mockGetReviewOptions.mockResolvedValueOnce({
    current_payable: '2', currency: 'INR', can_confirm: true, matching_payment_exists: false, candidates: [],
  });
  const renderer = await mountAs(
    { id: 'recipient-user', is_super_admin: false },
    { attempts: [needsReview], balances: squareBalance },
  );
  const previousRead = mockApi.getMockImplementation()!;
  let finishRefresh!: (value: typeof squareBalance) => void;
  const balanceRefresh = new Promise<typeof squareBalance>(resolve => { finishRefresh = resolve; });
  mockApi.mockImplementation((path: string) => path.endsWith('/balances') ? balanceRefresh : previousRead(path));

  await openReview(renderer);
  await act(async () => { interactive(renderer, 'payment-review-confirm').props.onPress(); });
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledWith('trip-1', 'attempt-1', { action: 'confirm_received' });
  expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('no payable'), 'info');
  expect(hosts(renderer, 'payment-review-confirm')).toHaveLength(0);
  expect(interactive(renderer, 'payment-review-close').props.disabled).toBe(false);
  await act(async () => { finishRefresh(squareBalance); });
});

it('keeps older reviews accessible in a guarded group and hands intent-linked reports to the reviewed workflow', async () => {
  const legacy = attempt({ status: 'needs_review', reason: 'no_current_payable' });
  const linked = attempt({ id: 'bound', status: 'needs_review', settlement_intent_id: 'intent-1' });
  mockAttemptId = 'attempt-1';
  mockUpdateAttemptRecipient.mockResolvedValue({ ...legacy, status: 'closed' });
  const renderer = await mountAs({ id: 'admin-user', is_super_admin: false }, {
    attempts: [legacy, linked], trip: { ...trip, financial_write_guard_version: 2 },
  });

  expect(hosts(renderer, 'payment-attempt-attempt-1')).toHaveLength(1);
  expect(hosts(renderer, 'payment-attempt-bound')).toHaveLength(0);
  expect(hosts(renderer, 'payment-attempt-review-attempt-1')).toHaveLength(1);
  expect(renderer.root.findByType('ReviewedSettlementHub').props.focusAttemptId).toBeUndefined();
  act(() => interactive(renderer, 'open-financial-review').props.onPress());
  expect(mockRouterPush).toHaveBeenCalledWith('/trip/trip-1/financial-review');

  await openReview(renderer);
  act(() => interactive(renderer, 'payment-review-close').props.onPress());
  act(() => closeDialog(renderer).props.textInput.onChangeText('Already accounted for'));
  await act(async () => { submitClose(renderer).onPress(); });
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledWith(
    'trip-1', 'attempt-1', { action: 'close_review', reason: 'Already accounted for' },
  );
  expect(hosts(renderer, 'payment-attempt-review-attempt-1')).toHaveLength(0);

  mockAttemptId = 'bound';
  act(() => renderer.update(<SettleUp />));
  expect(renderer.root.findByType('ReviewedSettlementHub').props.focusAttemptId).toBe('bound');
});

it('shows the payer the reported attempt with receiver controls reserved for reviewers', async () => {
  const renderer = await mountAs({ id: 'payer-user', is_super_admin: false }, {
    attempts: [attempt({ status: 'needs_review', reason: 'no_current_payable' })],
  });

  expect(hosts(renderer, 'payment-attempt-attempt-1')).toHaveLength(1);
  expect(hosts(renderer, 'payment-attempt-review-attempt-1')).toHaveLength(0);
});

it.each([false, true])('links the selected recorded payment with guarded = %s', async guarded => {
  const report = attempt({ status: 'needs_review', reason: 'no_current_payable', inr_amount: '8' });
  const candidate = { id: 'payment-1', fingerprint: 'a'.repeat(64), from_member_id: 'payer',
    to_member_id: 'recipient', amount: '8', currency: 'INR', created_at: '2026-12-16T11:00:00Z' };
  mockGetReviewOptions.mockResolvedValue({
    current_payable: '0', currency: 'INR', can_confirm: false, matching_payment_exists: true, candidates: [candidate],
  });
  mockUpdateAttemptRecipient.mockResolvedValue({ ...report, status: 'closed', reason: 'existing_payment_linked',
    review_link: { payment: candidate }, review_link_state: 'current' });
  const renderer = await mountAs({ id: guarded ? 'admin-user' : 'recipient-user', is_super_admin: false }, {
    attempts: [report], trip: { ...trip, financial_write_guard_version: guarded ? 2 : undefined },
  });

  await openReview(renderer);
  expect(mockGetReviewOptions).toHaveBeenCalledWith('trip-1', 'attempt-1', expect.anything());
  expect(interactive(renderer, 'payment-review-link').props.disabled).toBe(true);
  act(() => interactive(renderer, 'payment-review-candidate-payment-1').props.onPress());
  await act(async () => interactive(renderer, 'payment-review-link').props.onPress());
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledWith('trip-1', 'attempt-1', {
    action: 'link_existing_payment', payment_id: candidate.id, payment_fingerprint: candidate.fingerprint,
  });
  expect(renderer.root.findAllByType('T').map((item: any) => item.props.children)).toContain('Already recorded');
  expect(hosts(renderer, 'payment-review-sheet')).toHaveLength(0);
});

it('requires an explicit separate-transfer decision when a match exists and a payable remains', async () => {
  const report = attempt({ status: 'needs_review', reason: 'no_current_payable' });
  mockGetReviewOptions.mockResolvedValue({
    current_payable: '5', currency: 'INR', can_confirm: true, matching_payment_exists: true, candidates: [],
  });
  mockUpdateAttemptRecipient.mockResolvedValue({ ...report, status: 'settled_recipient_confirmed' });
  const renderer = await mountAs({ id: 'recipient-user', is_super_admin: false }, { attempts: [report] });
  await openReview(renderer);
  expect(hosts(renderer, 'payment-review-confirm')).toHaveLength(0);
  act(() => interactive(renderer, 'payment-review-separate').props.onPress());
  await act(async () => interactive(renderer, 'payment-review-confirm').props.onPress());
  expect(mockUpdateAttemptRecipient).toHaveBeenCalledWith('trip-1', 'attempt-1', {
    action: 'confirm_received', confirm_separate_transfer: true,
  });
});

it('keeps the original capped posting visible as the amount at confirmation', async () => {
  const renderer = await mountAs(
    { id: 'payer-user', is_super_admin: false },
    {
      attempts: [attempt({
        status: 'settled_recipient_confirmed',
        posted_amount: 25,
        reason: 'recipient_confirmed',
      })],
    },
  );

  const labels = renderer.root.findAllByType('T').map((item: any) => item.props.children);
  expect(labels).toContain('Posted at confirmation');
  expect(hosts(renderer, 'payment-attempt-capped-attempt-1')).toHaveLength(1);
});

it('labels confirmed ledger rows and opens a remark-only editor while retaining delete', async () => {
  const renderer = await mountAs(
    { id: 'recipient-user', is_super_admin: false },
    {
      payments: [{
        id: 'payment-1', from_member_id: 'payer', to_member_id: 'recipient', amount: 50,
        currency: 'INR', created_at: '2026-09-11T10:00:00+00:00',
        source: 'upi_recipient_confirmed', payment_attempt_id: 'attempt-1',
      }],
    },
  );
  const labels = renderer.root.findAllByType('T').map((item: any) => item.props.children);
  expect(labels).toContain('UPI — recipient confirmed');
  expect(hosts(renderer, 'payment-edit-payment-1')).toHaveLength(1);
  expect(hosts(renderer, 'payment-delete-btn-payment-1')).toHaveLength(1);
  act(() => { interactive(renderer, 'payment-edit-payment-1').props.onPress(); });
  expect(hosts(renderer, 'payment-locked-amount')).toHaveLength(1);
  expect(hosts(renderer, 'payment-amount-input')).toHaveLength(0);
  expect(hosts(renderer, 'payment-remark-continue')).toHaveLength(1);
});
