/* eslint-disable import/first, @typescript-eslint/no-require-imports */
jest.mock('../../ui/Sheet', () => ({ __esModule: true, default: (p: any) => p.visible ? require('react').createElement('Sheet', p, p.children) : null }));
jest.mock('../../ui/Icon', () => ({ __esModule: true, default: () => null }));
jest.mock('../../ui/CategoryBadge', () => ({ __esModule: true, default: () => null }));

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Platform } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';

const mockRefreshRuntimeConfig = jest.fn().mockResolvedValue(undefined);
const mockToastShow = jest.fn();
const mockRouterBack = jest.fn();
const mockRouterReplace = jest.fn();
const mockCaptureExpense = jest.fn();
const mockExpenseCaptureActive = jest.fn(() => false);
const mockListOutbox = jest.fn();
let mockSearchParams: { id: string; reviewId?: string } = { id: 't1' };

jest.mock('../../tokenStorage', () => ({ getStoredToken: jest.fn(), setStoredToken: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../../api', () => ({
  ApiError: jest.requireActual('../../api').ApiError,
  api: jest.fn(), quoteExchangeRate: jest.fn(), readExpenses: jest.fn(async (id: string) => ({ items: await require('../../api').api(`/trips/${id}/expenses`), complete: true })),
  uploadReceipt: jest.fn(),
}));
jest.mock('../../AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1' },
    multiCurrencyCapability: 'enabled',
    multiCurrencyExpensesEnabled: true,
    refreshRuntimeConfig: mockRefreshRuntimeConfig,
  }),
}));
jest.mock('../../ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      background: '#0a0d0c', surface: '#121715', surfaceMuted: '#1a221f',
      primary: '#87c0b2', primaryText: '#0a0d0c', textMain: '#f7f5f0',
      textMuted: '#8ea39d', border: '#24302c', danger: '#ff8a66',
      success: '#8fc98f', warning: '#f5c28f',
    },
  }),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockSearchParams,
  useRouter: () => ({ back: mockRouterBack, replace: mockRouterReplace, push: jest.fn() }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../../offlineStore', () => ({ offlineStore: {
  listOutbox: (...args: any[]) => mockListOutbox(...args),
} }));
jest.mock('../../offlineExpenses', () => ({
  ...jest.requireActual('../../offlineExpenses'),
  expenseCaptureActive: () => mockExpenseCaptureActive(),
  captureExpense: (...args: any[]) => mockCaptureExpense(...args),
}));
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('../../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../../SplitModeSelector', () => {
  const R = require('react');
  return {
    __esModule: true,
    default: (props: any) => R.createElement('SplitModeSelector', props),
    splitPreviewLabel: () => 'Split preview',
  };
});
jest.mock('../../ExactSplitEditor', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('ExactSplitEditor', props) };
});
jest.mock('../../ReceiptViewer', () => ({ __esModule: true, default: () => null }));
jest.mock('../../ConfirmModal', () => ({ __esModule: true, default: (p: any) => require('react').createElement('ConfirmModal', p) }));
jest.mock('../../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return {
    __esModule: true,
    FormScreen: stub('FormScreen'),
    Screen: stub('Screen'),
    Card: stub('Card'),
    Button: stub('Button'),
    Input: stub('Input'),
    Pill: stub('Pill'),
    CategoryPicker: require('../../ui/CategoryPicker').default,
    Icon: stub('Icon'),
    ActionSheet: stub('ActionSheet'),
    SkeletonCard: stub('SkeletonCard'),
    CurrencyPicker: stub('CurrencyPicker'),
    DateField: stub('DateField'),
    TimeField: stub('TimeField'),
    ExchangeRatePanel: require('../../ui/ExchangeRatePanel').default,
    useToast: () => ({ show: mockToastShow }),
  };
});

import AddExpense from '../../../app/trip/[id]/add-expense';
import { api, ApiError, quoteExchangeRate, type ExchangeRateQuoteParams } from '../../api';

const apiMock = api as unknown as jest.Mock;
const networkMock = jest.mocked(useNetInfo);
const defaultNetwork = networkMock();
const FAMILY_TRIP = {
  id: 't1',
  name: 'Family holiday',
  currency: 'INR',
  members: [{
    id: 'family-1',
    name: 'Sharma family',
    kind: 'family',
    family_members: ['Asha', 'Vik'],
    family_member_ids: ['person-1', 'person-2'],
  }],
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(Crypto.randomUUID).mockReturnValue('559403e6-43ba-4bdf-806d-7d1f5efd2936');
  networkMock.mockReturnValue(defaultNetwork);
  mockExpenseCaptureActive.mockReturnValue(false);
  mockCaptureExpense.mockResolvedValue(undefined);
  mockListOutbox.mockResolvedValue([]);
  mockSearchParams = { id: 't1' };
  apiMock.mockImplementation((path: string) => {
    if (path === '/trips/t1') return Promise.resolve(FAMILY_TRIP);
    if (path === '/trips/t1/expenses') return Promise.resolve([]);
    if (path === '/trips/t1/balances') return Promise.resolve({ net: {}, transfers: [], members: FAMILY_TRIP.members, currency: 'INR' });
    if (path === '/trips/t1/spend-summary') return Promise.resolve({ total: 0, count: 0, entities: [] });
    if (path === '/trips/t1/payments') return Promise.resolve([]);
    return Promise.reject(new Error(`Unexpected API path: ${path}`));
  });
});

async function mountScreen() {
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(<AddExpense />);
    mountedScreens.push(renderer);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return renderer;
}

const mountedScreens: ReturnType<typeof TestRenderer.create>[] = [];
afterEach(async () => {
  await act(async () => mountedScreens.splice(0).forEach((screen) => screen.unmount()));
});

async function openAndroidForeignForm(post: jest.Mock, startOffline = false) {
  mockExpenseCaptureActive.mockReturnValue(true);
  const read = apiMock.getMockImplementation()!;
  apiMock.mockImplementation((path: string, options?: { method?: string }) => {
    if (options?.method === 'POST') return post(path, options);
    if (path === '/trips/t1') return Promise.resolve({ ...FAMILY_TRIP, currency: 'AED' });
    return read(path);
  });
  if (startOffline) networkMock.mockReturnValue({
    ...defaultNetwork, isConnected: false, isInternetReachable: false,
  } as ReturnType<typeof useNetInfo>);
  jest.mocked(quoteExchangeRate).mockImplementation(async (input: ExchangeRateQuoteParams) => ({
    quote_id: 'qar-aed-quote', source_amount: String(input.amount), source_currency: 'QAR',
    target_currency: 'AED', target_amount: '101', rate: '1.01', requested_date: input.date ?? null,
    effective_rate_date: input.date ?? null, provider: 'frankfurter_v2_blended', mode: input.mode ?? 'automatic',
    cache_hit: false, requires_confirmation: true, stale: false, manual: input.mode === 'manual',
    provider_sources: [], expires_at: '2099-01-01T00:00:00Z',
  }));
  const renderer = await mountScreen();
  await act(async () => {
    formControl(renderer, 'ae-currency', 'onChange').props.onChange('QAR');
    formControl(renderer, 'ae-amount', 'onChangeText').props.onChangeText('100');
    formControl(renderer, 'ae-desc', 'onChangeText').props.onChangeText('Airport taxi');
    formControl(renderer, 'ae-date', 'onChangeText').props.onChangeText('10/12/2026');
  });
  return renderer;
}

async function approveAndroidQuote(renderer: Awaited<ReturnType<typeof mountScreen>>) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 440)); });
  await act(async () => formControl(renderer, 'ae-exchange-rate-approve').props.onPress());
}

it.each(['automatic', 'manual'])('saves a QAR expense to an AED group with an approved %s rate on Android', async (mode) => {
  const post = jest.fn().mockResolvedValue({ expense: { id: 'accepted' } });
  const renderer = await openAndroidForeignForm(post);
  expect(formControl(renderer, 'ae-submit').props.disabled).toBe(true);
  expect(formControl(renderer, 'ae-submit').props.label).toBe('Save transaction');
  expect(renderer.root.findAllByProps({ testID: 'ae-foreign-offline' })).toHaveLength(0);
  expect(formControl(renderer, 'ae-exchange-rate-automatic').props.label).toBe('Reference rate');
  if (mode === 'manual') {
    await act(async () => formControl(renderer, 'ae-exchange-rate-manual').props.onPress());
    await act(async () => formControl(renderer, 'ae-exchange-rate-manual-value', 'onChangeText').props.onChangeText('1.01'));
  }
  await approveAndroidQuote(renderer);
  expect(formControl(renderer, 'ae-submit').props.disabled).toBe(false);
  await act(async () => {
    const { onPress } = formControl(renderer, 'ae-submit').props;
    onPress();
    onPress();
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith('/trips/t1/expenses', expect.objectContaining({
    body: expect.objectContaining({
      client_mutation_id: expect.any(String),
      original_currency: 'QAR', original_amount: '100', split_member_ids: ['family-1'],
      expected_roster: { currency: 'AED', members: [
        { id: 'family-1', kind: 'family', family_member_ids: ['person-1', 'person-2'] },
      ] },
      conversion: { mode, quote_id: 'qar-aed-quote', approved: true, allow_stale: false,
        ...(mode === 'manual' ? { manual_input_type: 'rate', manual_rate: '1.01' } : {}) },
    }),
  }));
  expect(mockCaptureExpense).not.toHaveBeenCalled();
  expect(mockToastShow).toHaveBeenCalledWith('Transaction saved', 'success');
  expect(mockRouterBack).toHaveBeenCalledTimes(1);
  await act(async () => renderer.unmount());
});

it('reopens rate selection on reconnect and keeps the QAR draft', async () => {
  const post = jest.fn();
  const renderer = await openAndroidForeignForm(post, true);
  expect(formControl(renderer, 'ae-submit').props.label).toBe('Save on device');
  expect(renderer.root.findByProps({ testID: 'ae-foreign-offline' })).toBeTruthy();
  apiMock.mockClear();
  mockRefreshRuntimeConfig.mockClear();
  networkMock.mockReturnValue(defaultNetwork);
  await act(async () => renderer.update(<AddExpense />));
  expect(apiMock).toHaveBeenCalledWith('/trips/t1', expect.anything());
  expect(mockRefreshRuntimeConfig).toHaveBeenCalled();
  expect(formControl(renderer, 'ae-currency', 'onChange').props.value).toBe('QAR');
  expect(formControl(renderer, 'ae-amount', 'onChangeText').props.value).toBe('100');
  expect(formControl(renderer, 'ae-desc', 'onChangeText').props.value).toBe('Airport taxi');
  expect(formControl(renderer, 'ae-exchange-rate-manual')).toBeTruthy();
  expect(formControl(renderer, 'ae-submit').props.disabled).toBe(true);
  expect(post).not.toHaveBeenCalled();
  expect(mockCaptureExpense).not.toHaveBeenCalled();
  await act(async () => renderer.unmount());
});

it('retries an unconfirmed foreign save with the original approved request, then confirms the budget with the same ID', async () => {
  const post = jest.fn()
    .mockRejectedValueOnce(new ApiError('Request timed out', { code: 'timeout' }))
    .mockResolvedValueOnce({ requires_confirmation: true, budget_overage: 12, currency: 'AED' })
    .mockResolvedValueOnce({ expense: { id: 'accepted' } });
  const renderer = await openAndroidForeignForm(post);
  await approveAndroidQuote(renderer);
  await act(async () => formControl(renderer, 'ae-submit').props.onPress());
  expect(mockRouterBack).not.toHaveBeenCalled();
  expect(mockToastShow).not.toHaveBeenCalledWith('Transaction saved', 'success');
  expect(formControl(renderer, 'ae-submit').props.label).toBe('Retry original save');
  await act(async () => formControl(renderer, 'ae-amount', 'onChangeText').props.onChangeText('200'));
  await act(async () => formControl(renderer, 'ae-submit').props.onPress());
  const originalOptions = post.mock.calls[0][1];
  expect(originalOptions.body.original_amount).toBe('100');
  expect(post.mock.calls[1]).toEqual(['/trips/t1/expenses', originalOptions]);
  const budget = renderer.root.findAllByType('ConfirmModal' as any)
    .find((node: any) => node.props.visible && node.props.title === 'Budget warning');
  await act(async () => budget!.props.actions[1].onPress());
  expect(post.mock.calls[2]).toEqual(['/trips/t1/expenses?force=true', originalOptions]);
  expect(mockCaptureExpense).not.toHaveBeenCalled();
  expect(mockToastShow).toHaveBeenCalledWith('Transaction saved', 'success');
  expect(mockRouterBack).toHaveBeenCalledTimes(1);
  await act(async () => renderer.unmount());
});

it.each([
  ['android', false], ['android', true], ['ios', false], ['ios', true],
] as const)('opens the gallery directly on %s and preserves the form when canceled=%s', async (platform, canceled) => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
  const picker = require('expo-image-picker');
  picker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true });
  picker.launchImageLibraryAsync.mockResolvedValue(canceled ? { canceled: true, assets: null } : {
    canceled: false, assets: [{ uri: 'file:///bill.jpg', mimeType: 'image/jpeg', fileName: 'bill.jpg' }],
  });
  let renderer: any;
  try {
    renderer = await mountScreen();
    await act(async () => renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('120'));
    await act(async () => renderer.root.findByProps({ testID: 'ae-receipt' }).props.onPress());
    expect(picker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    expect(picker.launchImageLibraryAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 0.4, allowsEditing: true });
    expect(picker.requestMediaLibraryPermissionsAsync).toHaveBeenCalledTimes(platform === 'ios' ? 1 : 0);
    expect(renderer.root.findAllByProps({ testID: 'receipt-view' }).length > 0).toBe(!canceled);
    expect(renderer.root.findByProps({ testID: 'ae-amount' }).props.value).toBe('120');
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  }
});

it('handles denied iOS gallery access while retaining the populated Add form', async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  const picker = require('expo-image-picker');
  picker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false });
  let renderer: any;
  try {
    renderer = await mountScreen();
    await act(async () => renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('120'));
    await act(async () => renderer.root.findByProps({ testID: 'ae-receipt' }).props.onPress());
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(mockToastShow).toHaveBeenCalledWith('Allow photo access to attach a receipt.', 'error');
    expect(renderer.root.findByProps({ testID: 'ae-amount' }).props.value).toBe('120');
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  }
});

it('keeps a family-trip form stable for blank or incomplete amounts and previews valid amounts', async () => {
  const renderer = await mountScreen();
  const amountInput = renderer.root.findByProps({ testID: 'ae-amount' });

  expect(renderer.root.findAllByProps({ testID: 'ae-fam-preview-family-1' })).toHaveLength(0);

  for (const value of ['-', '.', '']) {
    await act(async () => { amountInput.props.onChangeText(value); });
    expect(renderer.root.findAllByProps({ testID: 'ae-fam-preview-family-1' })).toHaveLength(0);
  }

  await act(async () => { amountInput.props.onChangeText('10'); });
  const preview = renderer.root.findByProps({ testID: 'ae-fam-preview-family-1' });
  const previewText = Array.isArray(preview.props.children)
    ? preview.props.children.join('')
    : String(preview.props.children);
  expect(previewText).toContain('Asha ₹5');
  expect(previewText).toContain('Vik ₹5');
});

it('opens a saved roster in airplane mode without claiming the form can save', async () => {
  const reads = require('../../offlineReads');
  const loader = jest.spyOn(reads, 'loadTripReadBundle').mockResolvedValue({
    data: { trip: FAMILY_TRIP, expenses: [], balances: { net: {}, transfers: [] },
      spend: { total: 0, count: 0, entities: [] }, payments: [] },
    source: 'cache', fetchedAt: 1_700_000_000_000,
  });
  try {
    const renderer = await mountScreen();
    expect(renderer.root.findByProps({ testID: 'ae-amount' })).toBeTruthy();
    expect(renderer.root.findByProps({ testID: 'ae-submit' }).props.disabled).toBe(true);
    expect(renderer.root.findByProps({ testID: 'ae-receipt' }).props.disabled).toBe(true);
    expect(renderer.root.findByProps({ testID: 'offline-read-status' })).toBeTruthy();
  } finally {
    loader.mockRestore();
  }
});

it.each(['40', '-40'])('stages an ordinary Android group-currency %s entry from the cached form', async (amount) => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  mockExpenseCaptureActive.mockImplementation(jest.requireActual('../../offlineExpenses').expenseCaptureActive);
  const bundle = { trip: FAMILY_TRIP, expenses: [], balances: { net: {}, transfers: [] },
    spend: { total: 120, count: 1, entities: [] }, payments: [] };
  const loader = jest.spyOn(require('../../offlineReads'), 'loadTripReadBundle').mockResolvedValue({
    data: bundle, source: 'cache', fetchedAt: 1_700_000_000_000,
  });
  let renderer: any;
  try {
    renderer = await mountScreen();
    await act(async () => { renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText(amount); });
    const save = renderer.root.findByProps({ testID: 'ae-submit' });
    expect(save.props.label).toBe('Save on device');
    expect(save.props.disabled).toBe(false);
    await act(async () => { save.props.onPress(); });
    expect(mockCaptureExpense).toHaveBeenCalledTimes(1);
    expect(mockCaptureExpense.mock.calls[0][0]).toMatchObject({
      accountId: 'u1', tripId: 't1', operation: 'expense_create', state: 'queued',
      lastSafeErrorCode: null,
      payload: { original_amount: amount, original_currency: 'INR',
        split_member_ids: ['family-1'], expected_roster: { currency: 'INR' } },
    });
    expect(apiMock).not.toHaveBeenCalled();
    expect(bundle.spend).toEqual({ total: 120, count: 1, entities: [] });
    expect(mockToastShow).toHaveBeenCalledWith('Saved on this device. Pending sync.', 'success');
    expect(mockRouterBack).toHaveBeenCalledTimes(1);
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    loader.mockRestore();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  }
});

it('queues a selected family participant for a refund and ignores a duplicate tap', async () => {
  mockExpenseCaptureActive.mockReturnValue(true);
  let complete!: () => void;
  mockCaptureExpense.mockImplementation(() => new Promise<void>((resolve) => { complete = resolve; }));
  const renderer = await mountScreen();
  await act(async () => {
    renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('-90');
    renderer.root.findByType('SplitModeSelector' as any).props.onChange('PER_FAMILY');
    renderer.root.findByProps({ testID: 'ae-fammem-family-1-1' }).props.onPress();
  });
  const save = renderer.root.findByProps({ testID: 'ae-submit' });
  await act(async () => { save.props.onPress(); save.props.onPress(); await Promise.resolve(); });
  expect(mockCaptureExpense).toHaveBeenCalledTimes(1);
  const item = mockCaptureExpense.mock.calls[0][0];
  expect(item.payload).toMatchObject({
    original_amount: '-90', original_currency: 'INR', split_mode: 'PER_FAMILY',
    split_member_ids: ['family-1'], family_participants: { 'family-1': ['person-1'] },
  });
  expect(item.payload.expected_roster.members[0].family_member_ids).toEqual(['person-1', 'person-2']);
  await act(async () => { complete(); });
  expect(mockRouterBack).toHaveBeenCalledTimes(1);
});

it('saves a foreign refund offline for later quote approval without sending it', async () => {
  mockExpenseCaptureActive.mockReturnValue(true);
  const reads = require('../../offlineReads');
  const loader = jest.spyOn(reads, 'loadTripReadBundle').mockResolvedValue({
    data: { trip: FAMILY_TRIP, expenses: [], balances: { net: {}, transfers: [] },
      spend: { total: 0, count: 0, entities: [] }, payments: [] },
    source: 'cache', fetchedAt: 1_700_000_000_000,
  });
  try {
    const renderer = await mountScreen();
    await act(async () => {
      renderer.root.findByProps({ testID: 'ae-currency' }).props.onChange('USD');
      renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('-90');
    });
    expect(renderer.root.findByProps({ testID: 'ae-submit' }).props.disabled).toBe(false);
    expect(renderer.root.findByProps({ testID: 'ae-foreign-offline' })).toBeTruthy();
    await act(async () => { renderer.root.findByProps({ testID: 'ae-submit' }).props.onPress(); });
    expect(mockCaptureExpense).toHaveBeenCalledTimes(1);
    expect(mockCaptureExpense.mock.calls[0][0]).toMatchObject({
      state: 'needs_review', lastSafeErrorCode: 'conversion_review_needed',
      payload: { original_amount: '-90', original_currency: 'USD',
        split_member_ids: ['family-1'] },
    });
    expect(apiMock.mock.calls.some(([path]) => String(path).includes('/expenses'))).toBe(false);
  } finally { loader.mockRestore(); }
});

it('keeps the form and does not claim success when device storage fails', async () => {
  mockExpenseCaptureActive.mockReturnValue(true);
  mockCaptureExpense.mockRejectedValue(new Error('disk full'));
  const renderer = await mountScreen();
  await act(async () => { renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('90'); });
  await act(async () => { renderer.root.findByProps({ testID: 'ae-submit' }).props.onPress(); });
  expect(mockRouterBack).not.toHaveBeenCalled();
  expect(renderer.root.findByProps({ testID: 'ae-amount' }).props.value).toBe('90');
  expect(mockToastShow).toHaveBeenCalledWith(
    'Not saved on this device. Your form is still here; please try again.', 'error');
  expect(mockToastShow).not.toHaveBeenCalledWith('Saved on this device. Pending sync.', 'success');
  const firstUuid = mockCaptureExpense.mock.calls[0][0].clientMutationId;
  mockCaptureExpense.mockResolvedValue(undefined);
  await act(async () => { renderer.root.findByProps({ testID: 'ae-submit' }).props.onPress(); });
  expect(mockCaptureExpense.mock.calls[1][0].clientMutationId).toBe(firstUuid);
  expect(mockRouterBack).toHaveBeenCalledTimes(1);
});

it('captures exact person allocations without expanding to everyone', async () => {
  mockExpenseCaptureActive.mockReturnValue(true);
  const renderer = await mountScreen();
  await act(async () => {
    renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('-90');
    renderer.root.findByType('SplitModeSelector' as any).props.onChange('EXACT');
  });
  await act(async () => {
    renderer.root.findByType('ExactSplitEditor' as any).props.onChange([
      { memberId: 'person-1', entityId: 'family-1', included: true, amount: 90 },
      { memberId: 'person-2', entityId: 'family-1', included: false, amount: null },
    ]);
  });
  await act(async () => { renderer.root.findByProps({ testID: 'ae-submit' }).props.onPress(); });
  expect(mockCaptureExpense).toHaveBeenCalledTimes(1);
  expect(mockCaptureExpense.mock.calls[0][0].payload).toMatchObject({
    split_mode: 'EXACT', split_member_ids: ['family-1'],
    original_custom_amounts: { 'person-1': 90 }, original_amount: '-90',
  });
});

it('rehydrates a rejected family refund and atomically requeues its edited intent', async () => {
  mockExpenseCaptureActive.mockReturnValue(true);
  mockSearchParams = { id: 't1', reviewId: 'old-uuid' };
  mockListOutbox.mockResolvedValue([{
    clientMutationId: 'old-uuid', tripId: 't1', operation: 'expense_create',
    state: 'needs_review', payload: {
      original_amount: '-90', original_currency: 'INR', category: 'Food',
      description: 'Family refund', note: 'Two refunded seats', date: '25-09-26', time: null,
      paid_by_member_id: 'family-1', split_member_ids: ['family-1'],
      split_mode: 'PER_FAMILY', family_participants: { 'family-1': ['person-1'] },
      expected_roster: { currency: 'INR', members: [
        { id: 'family-1', kind: 'family', family_member_ids: ['person-1', 'person-2'] },
      ] },
    },
  }]);
  const renderer = await mountScreen();
  expect(renderer.root.findByProps({ testID: 'ae-amount' }).props.value).toBe('-90');
  expect(formControl(renderer, 'ae-note', 'onChangeText').props.value).toBe('Two refunded seats');
  expect(renderer.root.findByType('SplitModeSelector' as any).props.value).toBe('PER_FAMILY');
  await act(async () => {
    renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('-80');
    formControl(renderer, 'ae-note', 'onChangeText').props.onChangeText('  One refunded seat  ');
  });
  await act(async () => { renderer.root.findByProps({ testID: 'ae-submit' }).props.onPress(); });
  expect(mockCaptureExpense).toHaveBeenCalledTimes(1);
  expect(mockCaptureExpense.mock.calls[0][1]).toBe('old-uuid');
  expect(mockCaptureExpense.mock.calls[0][0].clientMutationId).not.toBe('old-uuid');
  expect(mockCaptureExpense.mock.calls[0][0].payload).toMatchObject({
    original_amount: '-80', split_member_ids: ['family-1'], note: 'One refunded seat',
    family_participants: { 'family-1': ['person-1'] },
  });
  expect(mockRouterReplace).toHaveBeenCalledWith({
    pathname: '/trip/[id]', params: { id: 't1', tab: 'expenses' },
  });
});

it('keeps Food as default and submits an approved new category string without changing form state', async () => {
  mockExpenseCaptureActive.mockReturnValue(true);
  const renderer = await mountScreen();
  expect(renderer.root.findByType(require('../../ui/CategoryPicker').default).props.value).toBe('Food');
  await act(async () => {
    renderer.root.findByProps({ testID: 'ae-amount' }).props.onChangeText('120');
    renderer.root.findByType(require('../../ui/CategoryPicker').default).props.onChange('Subscriptions & Memberships');
  });
  expect(renderer.root.findByProps({ testID: 'ae-amount' }).props.value).toBe('120');
  await act(async () => { renderer.root.findByProps({ testID: 'ae-submit' }).props.onPress(); });
  expect(mockCaptureExpense.mock.calls[0][0].payload).toMatchObject({ category: 'Subscriptions & Memberships', original_amount: '120' });
});

function formControl(r: any, id: string, event = 'onPress') { return r.root.findAll((n: any) => n.props.testID === id && typeof n.props[event] === 'function')[0]; }

it('expands the optional note and blocks saving until the trimmed text fits', async () => {
  const r = await mountScreen();
  const noteInput = { testID: 'ae-note', accessibilityLabel: 'Note (optional)' };
  expect(r.root.findAllByProps(noteInput)).toHaveLength(0);
  await act(async () => formControl(r, 'ae-note-add').props.onPress());
  expect(r.root.findAllByProps(noteInput).length).toBeGreaterThan(0);
  await act(async () => formControl(r, 'ae-amount', 'onChangeText').props.onChangeText('120'));
  const overLimit = '🧾'.repeat(150);
  await act(async () => formControl(r, 'ae-note', 'onChangeText').props.onChangeText(overLimit));
  expect(formControl(r, 'ae-note', 'onChangeText').props.value).toBe(overLimit);
  expect(r.root.findAllByProps({ testID: 'ae-note-count', accessibilityLabel: '150 of 149 characters' }).length).toBeGreaterThan(0);
  expect(r.root.findAllByProps({ testID: 'ae-note-error' }).length).toBeGreaterThan(0);
  expect(formControl(r, 'ae-submit').props.disabled).toBe(true);
  await act(async () => formControl(r, 'ae-submit').props.onPress());
  expect(apiMock.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);

  const allowed = '🧾'.repeat(149);
  await act(async () => formControl(r, 'ae-note', 'onChangeText').props.onChangeText(` ${allowed}\n `));
  expect(formControl(r, 'ae-submit').props.disabled).toBe(false);
  await act(async () => formControl(r, 'ae-submit').props.onPress());
  expect(apiMock.mock.calls.find((call) => call[1]?.method === 'POST')?.[1].body.note).toBe(allowed);
  await act(async () => r.unmount());
});
async function exerciseChooser(r: any, prefix: string) {
  await act(async () => formControl(r, `${prefix}-category`).props.onPress());
  await act(async () => formControl(r, `${prefix}-category-search`, 'onChangeText').props.onChangeText('taxi'));
  expect(formControl(r, `${prefix}-category-option-Local Transportation`).props.accessibilityRole).toBe('radio');
  await act(async () => r.root.findByType('Sheet' as any).props.onClose());
  await act(async () => formControl(r, `${prefix}-category`).props.onPress());
  expect(formControl(r, `${prefix}-category-search`, 'onChangeText').props.value).toBe('');
  await act(async () => formControl(r, `${prefix}-category-search`, 'onChangeText').props.onChangeText('taxes'));
  await act(async () => formControl(r, `${prefix}-category-option-Taxes & Government Fees`).props.onPress());
}

it.each(['ordinary', 'EXACT', 'family', 'foreign'])('preserves a populated %s Add form through cancel/search/select/reopen and budget confirmation', async (kind) => {
  jest.spyOn(require('react-native'), 'findNodeHandle').mockReturnValue(null);
  const quote = require('../../api').quoteExchangeRate as jest.Mock;
  quote.mockResolvedValue({ quote_id: 'stable-quote', source_amount: '120', source_currency: 'USD', target_currency: 'INR', target_amount: '9960', rate: '83', requested_date: '2026-10-03', effective_rate_date: '2026-10-02', provider: 'frankfurter_v2_blended', mode: 'automatic', stale: false, manual: false, provider_sources: [], expires_at: '2099-01-01T00:00:00Z' });
  require('expo-image-picker').requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true });
  require('expo-image-picker').launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///populated-receipt.jpg', mimeType: 'image/jpeg', fileName: 'receipt.jpg' }] });
  apiMock.mockImplementation((path: string, options: any) => {
    if (options?.method === 'POST') return Promise.resolve(path.includes('force=true') ? { expense: { id: 'saved' } } : { requires_confirmation: true, total: 900, budget: 100, over_by: 800 });
    if (path === '/trips/t1') return Promise.resolve({ ...FAMILY_TRIP, budget: 100 });
    if (path.endsWith('/expenses') || path.endsWith('/payments')) return Promise.resolve([]);
    return Promise.resolve({ net: {}, transfers: [], total: 0, entities: [] });
  });
  const r = await mountScreen();
  await act(async () => formControl(r, 'ae-note-add').props.onPress());
  await act(async () => {
    formControl(r, 'ae-amount', 'onChangeText').props.onChangeText('120');
    formControl(r, 'ae-desc', 'onChangeText').props.onChangeText('Preserved receipt and participants');
    formControl(r, 'ae-note', 'onChangeText').props.onChangeText('Reserved at the group rate');
    formControl(r, 'ae-date', 'onChangeText').props.onChangeText('03/10/2026');
    formControl(r, 'ae-time', 'onChange').props.onChange('14:35');
    if (kind === 'foreign') formControl(r, 'ae-currency', 'onChange').props.onChange('USD');
    if (kind === 'family') { r.root.findByType('SplitModeSelector' as any).props.onChange('PER_FAMILY'); formControl(r, 'ae-fammem-family-1-1').props.onPress(); }
    if (kind === 'EXACT') r.root.findByType('SplitModeSelector' as any).props.onChange('EXACT');
  });
  if (kind === 'EXACT') await act(async () => r.root.findByType('ExactSplitEditor' as any).props.onChange([
    { memberId: 'person-1', entityId: 'family-1', included: true, amount: 80 }, { memberId: 'person-2', entityId: 'family-1', included: true, amount: 40 } ]));
  await act(async () => formControl(r, 'ae-receipt').props.onPress());
  if (kind === 'foreign') { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); }); await act(async () => formControl(r, 'ae-exchange-rate-approve').props.onPress()); }
  const before = ['ae-amount', 'ae-desc', 'ae-date', 'ae-time', 'ae-currency'].map((id) => r.root.findByProps({ testID: id }).props.value);
  const fxBefore = r.root.findByType(require('../../ui/ExchangeRatePanel').default).props;
  const requests = quote.mock.calls.length;
  await exerciseChooser(r, 'ae');
  await act(async () => formControl(r, 'ae-category').props.onPress());
  expect(formControl(r, 'ae-category-option-Taxes & Government Fees').props.accessibilityState.checked).toBe(true);
  await act(async () => r.root.findByType('Sheet' as any).props.onRequestClose());
  expect(['ae-amount', 'ae-desc', 'ae-date', 'ae-time', 'ae-currency'].map((id) => r.root.findByProps({ testID: id }).props.value)).toEqual(before);
  expect(r.root.findByProps({ testID: 'receipt-view' })).toBeTruthy();
  expect(r.root.findByType(require('../../ui/ExchangeRatePanel').default).props).toEqual(fxBefore);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
  expect(quote).toHaveBeenCalledTimes(requests); expect(requests).toBe(kind === 'foreign' ? 1 : 0);
  await act(async () => formControl(r, 'ae-submit').props.onPress());
  expect(mockRouterBack).not.toHaveBeenCalled();
  const post = apiMock.mock.calls.find((c) => c[1]?.method === 'POST')![1].body;
  expect(post.note).toBe('Reserved at the group rate');
  expect(post).toMatchObject({ category: 'Taxes & Government Fees', original_amount: '120', original_currency: kind === 'foreign' ? 'USD' : 'INR', description: 'Preserved receipt and participants', paid_by_member_id: 'family-1', date: '03-10-26', time: '14:35', split_mode: kind === 'family' ? 'PER_FAMILY' : kind === 'EXACT' ? 'EXACT' : 'PER_CAPITA' });
  if (kind === 'EXACT') expect(post.original_custom_amounts).toEqual({ 'person-1': 80, 'person-2': 40 });
  if (kind === 'family') expect(post.family_participants).toEqual({ 'family-1': ['person-1'] });
  if (kind === 'foreign') expect(post.conversion).toMatchObject({ quote_id: 'stable-quote', approved: true });
  await act(async () => r.root.findAllByType('ConfirmModal' as any).find((n: any) => n.props.visible && n.props.title === 'Budget warning').props.actions[1].onPress());
  expect(apiMock.mock.calls.filter((c) => c[1]?.method === 'POST')[1][1].body).toEqual(post);
  expect(require('../../api').uploadReceipt).toHaveBeenCalledWith('t1', 'saved', { uri: 'file:///populated-receipt.jpg', mimeType: 'image/jpeg', fileName: 'receipt.jpg' });
  expect(mockRouterBack).toHaveBeenCalledTimes(1);
  await act(async () => r.unmount()); jest.restoreAllMocks();
});
