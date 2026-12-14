/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { Dimensions, Modal, StyleSheet, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

let mockSessionMode = 'online';
let mockAccountId = 'u1';
const mockRouterPush = jest.fn();

jest.mock('../../api', () => ({ api: jest.fn() }));
jest.mock('../../AuthContext', () => ({ useAuth: () => ({
  user: { id: mockAccountId, name: 'Ada Traveller' }, sessionMode: mockSessionMode,
}) }));
jest.mock('../../ThemeContext', () => ({
  useTheme: () => ({ colors: new Proxy({}, { get: () => '#123456' }), mode: 'dark' }),
}));
jest.mock('expo-router', () => {
  const R = require('react');
  return {
    useRouter: () => ({ push: mockRouterPush }),
    useFocusEffect: (callback: any) => { R.useEffect(() => callback(), [callback]); },
  };
});
jest.mock('../../T', () => {
  const R = require('react');
  const { Text: RNText } = require('react-native');
  return { __esModule: true, default: (props: any) => R.createElement(RNText, props, props.children) };
});
jest.mock('../../composition', () => ({ compositionLabel: () => '2 individuals' }));
jest.mock('../../date', () => ({ formatTripDates: () => 'dates' }));
jest.mock('../../UnverifiedBanner', () => ({ __esModule: true, default: () => null }));
jest.mock('../../ConfirmModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../../useReadRecovery', () => ({ __esModule: true, default: () => {} }));
jest.mock('../../TabPageHeader', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('TabPageHeader', props) };
});
jest.mock('../../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props?.children);
  return {
    __esModule: true,
    Screen: stub('Screen'), TabScreen: stub('Screen'), Card: stub('Card'), Button: stub('Button'),
    ListRow: stub('ListRow'), EmptyState: stub('EmptyState'),
    AmountText: stub('AmountText'), SkeletonCard: stub('SkeletonCard'),
    Icon: stub('Icon'), IconButton: stub('IconButton'),
  };
});

import Dashboard from '../../../app/(tabs)/dashboard';
import { api } from '../../api';
import * as dashboardReads from '../../offlineReads';

const apiMock = api as unknown as jest.Mock;
const renderers: any[] = [];

function configure(rows: { id: string; currency: string; balance: number; activity?: string }[]) {
  const trips = rows.map((row) => ({
    id: row.id, name: row.id, code: row.id.toUpperCase(), currency: row.currency, members: [],
    last_activity_at: row.activity,
  }));
  apiMock.mockImplementation((path: string) => {
    if (path === '/trips') return Promise.resolve(trips);
    const id = path.split('/')[2];
    const row = rows.find((candidate) => candidate.id === id)!;
    return Promise.resolve({
      net: { [`member-${id}`]: row.balance },
      members: [{ id: `member-${id}`, name: 'Ada', kind: 'individual', user_id: mockAccountId }],
      currency: row.currency,
      per_person: [],
    });
  });
}

async function renderDashboard() {
  let renderer: any;
  await act(async () => { renderer = TestRenderer.create(<Dashboard />); });
  renderers.push(renderer);
  return renderer;
}

function visibleText(renderer: any): string {
  return renderer.root.findAllByType(Text)
    .map((node: any) => node.props.children)
    .flat(Infinity)
    .filter((value: unknown) => typeof value === 'string')
    .join(' ');
}

function byId(renderer: any, id: string) {
  return renderer.root.findAllByProps({ testID: id })[0];
}

function rowLabel(renderer: any, id: string): string | undefined {
  return renderer.root.findAllByProps({ testID: id })
    .find((node: any) => node.props.accessibilityLabel)?.props.accessibilityLabel;
}

async function press(renderer: any, id: string) {
  await act(async () => { await byId(renderer, id).props.onPress(); });
}

async function refresh(renderer: any) {
  const screen = renderer.root.findAll((node: any) => node.type === 'Screen')[0];
  await act(async () => { await screen.props.onRefresh(); });
}

function setViewport(width = 390, fontScale = 1) {
  const dimensions = { width, height: 844, scale: 1, fontScale };
  Dimensions.set({ window: dimensions, screen: dimensions });
}

beforeEach(() => {
  apiMock.mockReset();
  mockRouterPush.mockReset();
  mockAccountId = 'u1';
  mockSessionMode = 'online';
  setViewport();
});

afterEach(() => {
  act(() => { renderers.splice(0).forEach((renderer) => renderer.unmount()); });
  jest.restoreAllMocks();
});

describe('Home Net Position', () => {
  it('does not turn a missing offline copy into zero trips or a zero balance', async () => {
    apiMock.mockRejectedValue(new Error('offline'));
    const renderer = await renderDashboard();
    expect(visibleText(renderer)).toContain('Connect to refresh your groups');
    expect(visibleText(renderer)).not.toMatch(/unavailable/i);
    expect(renderer.root.findAll((node: any) => node.type === 'AmountText')).toHaveLength(0);
    expect(renderer.root.findAll((node: any) => node.props?.testID === 'dash-unavailable').length)
      .toBeGreaterThan(0);
  });

  it('recovers from a failed first load through the visible retry action', async () => {
    apiMock.mockRejectedValue(Object.assign(new Error('offline'), { code: 'network' }));
    const renderer = await renderDashboard();
    expect(visibleText(renderer)).toContain("You're offline");
    expect(renderer.root.findAll((node: any) => node.type === 'Button')
      .every((node: any) => node.props.disabled)).toBe(true);
    configure([{ id: 't1', currency: 'INR', balance: 450 }]);
    await act(async () => {
      await renderer.root.findAll((node: any) => node.type === 'EmptyState')[0].props.onCta();
    });
    expect(renderer.root.findAll((node: any) => node.type === 'AmountText')[0].props.value).toBe(450);
    expect(visibleText(renderer)).not.toContain("You're offline");
  });

  it('uses a live request on Retry even when the session started offline', async () => {
    mockSessionMode = 'offline';
    const loader = jest.spyOn(dashboardReads, 'loadDashboardOverview').mockResolvedValue({
      data: null, source: 'unavailable', fetchedAt: null, failure: 'offline',
    });
    const renderer = await renderDashboard();
    expect(loader).toHaveBeenLastCalledWith('u1', true);
    await act(async () => {
      await renderer.root.findAll((node: any) => node.type === 'EmptyState')[0].props.onCta();
    });
    expect(loader).toHaveBeenLastCalledWith('u1', false);
  });

  it.each([
    [1250, true],
    [-800, false],
    [0, false],
  ])('shows only the trip count beneath balance %s', async (balance, signed) => {
    configure([{ id: 't1', currency: 'INR', balance: balance as number }]);
    const renderer = await renderDashboard();
    const amount = renderer.root.findAll((node: any) => node.type === 'AmountText')[0];
    expect(amount.props).toMatchObject({
      value: balance,
      currency: 'INR',
      currencyDisplay: 'code',
      variant: 'moneyLg',
      signed,
    });
    const copy = visibleText(renderer);
    expect(copy).toContain('1 group');
    expect(byId(renderer, 'dash-more-currencies')).toBeUndefined();
    expect(copy).not.toMatch(/You come out ahead|You owe overall|All settled up/);
    if (balance === 0) expect(amount.props.signed).toBe(false);
  });

  it('rounds a non-integral API balance before rendering the hero amount', async () => {
    configure([{ id: 't1', currency: 'INR', balance: 1250.5 }]);
    const renderer = await renderDashboard();
    const amount = renderer.root.findAll((node: any) => node.type === 'AmountText')[0];
    expect(amount.props.value).toBe(1251);
  });

  it.each([
    ['GBP', 0],
    ['GBP', 500],
    ['USD', -10],
    ['EUR', 250],
    ['LKR', 10000],
  ])('keeps the most-used currency on Home when a %s trip has balance %s', async (currency, balance) => {
    configure([
      { id: 'inr', currency: 'INR', balance: 2000 },
      { id: 'foreign', currency, balance },
      { id: 'settled', currency: 'INR', balance: 0 },
    ]);
    const renderer = await renderDashboard();
    const amounts = renderer.root.findAll((node: any) => node.type === 'AmountText');
    expect(amounts).toHaveLength(1);
    expect(amounts[0].props).toMatchObject({
      value: 2000, currency: 'INR', currencyDisplay: 'code', variant: 'moneyLg',
    });
    const copy = visibleText(renderer);
    expect(copy).toContain('3 groups');
    expect(copy).toContain('View more currencies');
    expect(copy).not.toContain('Balances vary by currency');
  });

  it('totals only INR trips without adding or relabelling foreign balances', async () => {
    configure([
      { id: 'inr-owed', currency: 'INR', balance: 1250 },
      { id: 'inr-owing', currency: 'INR', balance: -800 },
      { id: 'gbp', currency: 'GBP', balance: 999 },
    ]);
    const renderer = await renderDashboard();
    const amounts = renderer.root.findAll((node: any) => node.type === 'AmountText');
    expect(amounts).toHaveLength(1);
    expect(amounts[0].props).toMatchObject({ value: 450, currency: 'INR', signed: true });
    expect(visibleText(renderer)).toContain('3 groups');
  });

  it('shows INR zero when there are no trips', async () => {
    configure([]);
    const renderer = await renderDashboard();
    const amount = renderer.root.findAll((node: any) => node.type === 'AmountText')[0];
    expect(amount.props).toMatchObject({ value: 0, currency: 'INR', signed: false });
    expect(visibleText(renderer)).toContain('0 groups');
    expect(byId(renderer, 'dash-more-currencies')).toBeUndefined();
  });

  it('uses the existing Home card with the official currency of an account’s only group', async () => {
    configure([{ id: 'gbp', currency: 'GBP', balance: -500 }]);
    const renderer = await renderDashboard();
    const amounts = renderer.root.findAll((node: any) => node.type === 'AmountText');
    expect(amounts).toHaveLength(1);
    expect(amounts[0].props).toMatchObject({ value: -500, currency: 'GBP', signed: false });
    expect(visibleText(renderer)).toContain('1 group');
    expect(byId(renderer, 'dash-more-currencies')).toBeUndefined();
  });

  it('adds a linked family member’s personal balance to the standalone balance in the same currency', async () => {
    configure([
      { id: 'standalone', currency: 'AED', balance: -100 },
      { id: 'family', currency: 'AED', balance: 0 },
    ]);
    const standalone = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((path: string) => path === '/trips/family/balances' ? Promise.resolve({
      members: [{
        id: 'family', kind: 'family', family_member_ids: ['member1', 'member2'],
        family_member_user_ids: ['other-user', 'u1'],
      }],
      net: { family: 750 },
      currency: 'AED',
      per_person: [{ member_id: 'family', members: [{ id: 'member1', net: 500 }, { id: 'member2', net: 250 }] }],
    }) : standalone(path));
    const renderer = await renderDashboard();
    expect(byId(renderer, 'dash-net-balance').props).toMatchObject({ currency: 'AED', value: 150 });
    expect(visibleText(renderer)).toContain('2 groups');
    expect(byId(renderer, 'dash-more-currencies')).toBeUndefined();
  });

  it('opens other currencies from the same complete offline overview without fetching', async () => {
    jest.spyOn(dashboardReads, 'loadDashboardOverview').mockResolvedValueOnce({
      data: {
        trips: [
          { id: 'inr', name: 'INR trip', currency: 'INR', members: [], last_activity_at: '2026-12-14T00:00:00Z' },
          { id: 'gbp', name: 'GBP trip', currency: 'GBP', members: [] },
        ],
        balances: {
          inr: { currency: 'INR', balance: 12241 },
          gbp: { currency: 'GBP', balance: 0 },
        },
      },
      source: 'cache', fetchedAt: 1,
    });
    const renderer = await renderDashboard();
    const amounts = renderer.root.findAll((node: any) => node.type === 'AmountText');
    expect(amounts).toHaveLength(1);
    expect(amounts[0].props).toMatchObject({ value: 12241, currency: 'INR' });
    expect(renderer.root.findAll((node: any) => node.type === 'Button')
      .every((node: any) => node.props.disabled)).toBe(true);
    await press(renderer, 'dash-more-currencies');
    expect(visibleText(renderer)).toContain('Showing saved balances');
    expect(rowLabel(renderer, 'dash-currency-row-GBP')).toContain('Zero net');
    expect(apiMock).not.toHaveBeenCalled();
  });

  it.each([
    [320, 1, 'column'],
    [360, 1, 'column'],
    [390, 1, 'row'],
    [768, 1, 'row'],
    [1440, 1, 'row'],
    [390, 1.5, 'column'],
  ])('keeps the INR card and actions consistent at width %s and font scale %s',
    async (width, fontScale, direction) => {
      setViewport(width as number, fontScale as number);
      configure([
        { id: 'inr', currency: 'INR', balance: 12241, activity: '2026-12-14T00:00:00Z' },
        { id: 'gbp', currency: 'GBP', balance: 0 },
      ]);
      const renderer = await renderDashboard();
      const actions = renderer.root.findByProps({ testID: 'dash-actions' });
      expect(StyleSheet.flatten(actions.props.style).flexDirection).toBe(direction);
      const amounts = renderer.root.findAll((node: any) => node.type === 'AmountText');
      expect(amounts).toHaveLength(1);
      expect(amounts[0].props).toMatchObject({
        value: 12241, currency: 'INR', variant: 'moneyLg',
      });
      expect(StyleSheet.flatten(amounts[0].props.style).textAlign).toBe('left');
      expect(byId(renderer, 'dash-more-currencies')).toBeDefined();
      expect(renderer.root.findAll((node: any) => node.type === 'Button')
        .map((node: any) => node.props.label)).toEqual(['Create group', 'Join group']);
    });

  it('contains no redundant You owe / You\'re owed metric cards', async () => {
    configure([{ id: 't1', currency: 'INR', balance: 0 }]);
    const renderer = await renderDashboard();
    expect(renderer.root.findAll((node: any) => (
      node.props.testID === 'dash-you-owe' || node.props.testID === 'dash-you-owed'
    ))).toHaveLength(0);
  });

  it('shows all 14 other currencies in sections, with a smaller, borderless Home link', async () => {
    const currencies = ['AED', 'AUD', 'CAD', 'CHF', 'EUR', 'GBP', 'JPY', 'KWD',
      'LKR', 'NPR', 'SAR', 'SGD', 'THB', 'USD'];
    configure([
      { id: 'home1', currency: 'INR', balance: 9104 },
      { id: 'home2', currency: 'INR', balance: -1000 },
      ...currencies.map((currency, index) => ({ id: currency, currency, balance: index - 6 })),
    ]);
    const renderer = await renderDashboard();
    const link = byId(renderer, 'dash-more-currencies');
    expect(StyleSheet.flatten(link.props.style({ pressed: false }))).toMatchObject({ minHeight: 44 });
    expect(StyleSheet.flatten(link.props.style({ pressed: false })).borderTopWidth).toBeUndefined();
    expect(link.findAllByType(Text).some((node: any) => node.props.variant === 'caption')).toBe(true);
    expect(visibleText(renderer)).toContain('View more currencies');
    expect(visibleText(renderer)).not.toContain('15 currencies');
    const requestCount = apiMock.mock.calls.length;

    await press(renderer, 'dash-more-currencies');
    const text = visibleText(renderer);
    expect(text.indexOf('You owe')).toBeLessThan(text.indexOf('You’re owed'));
    expect(text.indexOf('You’re owed')).toBeLessThan(text.indexOf('Zero net'));
    expect(byId(renderer, 'dash-currency-row-INR')).toBeUndefined();
    for (const currency of currencies) expect(byId(renderer, `dash-currency-row-${currency}`)).toBeDefined();
    expect(apiMock).toHaveBeenCalledTimes(requestCount);
  });

  it('drills into offsetting group balances and uses system back and header back', async () => {
    configure([
      { id: 'home1', currency: 'INR', balance: 9104 },
      { id: 'home2', currency: 'INR', balance: -1000 },
      { id: 'home3', currency: 'INR', balance: 0 },
      { id: 'dubai', currency: 'AED', balance: -1874 },
      { id: 'abu-dhabi', currency: 'AED', balance: 1874 },
    ]);
    const renderer = await renderDashboard();
    await press(renderer, 'dash-more-currencies');
    await press(renderer, 'dash-currency-row-AED');
    expect(rowLabel(renderer, 'dash-currency-group-dubai')).toContain('You owe AED 1,874');
    expect(visibleText(renderer)).toContain('-1,874');
    expect(visibleText(renderer)).toContain('+1,874');
    await act(async () => { renderer.root.findByType(Modal).props.onRequestClose(); });
    expect(byId(renderer, 'dash-currency-row-AED')).toBeDefined();
    await press(renderer, 'dash-currency-back');
    expect(byId(renderer, 'dash-currency-details')).toBeUndefined();

    await press(renderer, 'dash-more-currencies');
    await press(renderer, 'dash-currency-row-AED');
    await press(renderer, 'dash-currency-group-dubai');
    expect(mockRouterPush).toHaveBeenCalledWith('/trip/dubai');
    expect(byId(renderer, 'dash-currency-details')).toBeUndefined();
  });

  it('offers retry in the detail view when membership is known and balances are unavailable', async () => {
    const trips = [
      { id: 'inr', name: 'INR trip', currency: 'INR', members: [], last_activity_at: '2026-12-14T00:00:00Z' },
      { id: 'aed', name: 'AED trip', currency: 'AED', members: [] },
    ];
    const loader = jest.spyOn(dashboardReads, 'loadDashboardOverview').mockResolvedValueOnce({
      data: { trips, balances: null }, source: 'live', fetchedAt: 1, failure: 'other',
    });
    const renderer = await renderDashboard();
    expect(byId(renderer, 'dash-net-balance')).toBeUndefined();
    await press(renderer, 'dash-more-currencies');
    expect(visibleText(renderer)).toContain('Balance unavailable');
    loader.mockResolvedValueOnce({
      data: { trips, balances: { inr: { currency: 'INR', balance: 4 }, aed: { currency: 'AED', balance: -1874 } } },
      source: 'live', fetchedAt: 2,
    });
    await press(renderer, 'dash-currency-retry');
    expect(byId(renderer, 'dash-currency-retry')).toBeUndefined();
    expect(rowLabel(renderer, 'dash-currency-row-AED')).toContain('You owe AED 1,874');
  });

  it('switches currency after the first group and restores INR after leaving the last one', async () => {
    configure([]);
    const renderer = await renderDashboard();
    expect(byId(renderer, 'dash-net-balance').props).toMatchObject({ currency: 'INR', value: 0 });
    configure([{ id: 'aed', currency: 'AED', balance: 0 }]);
    await refresh(renderer);
    expect(byId(renderer, 'dash-net-balance').props).toMatchObject({ currency: 'AED', value: 0 });
    expect(byId(renderer, 'dash-more-currencies')).toBeUndefined();
    configure([]);
    await refresh(renderer);
    expect(byId(renderer, 'dash-net-balance').props).toMatchObject({ currency: 'INR', value: 0 });
  });

  it('clears a selected currency removed by refresh and clears the overlay on account switch', async () => {
    const rows = [
      { id: 'home1', currency: 'INR', balance: 9104 },
      { id: 'home2', currency: 'INR', balance: 0 },
      { id: 'dubai', currency: 'AED', balance: -1874 },
      { id: 'london', currency: 'GBP', balance: 33 },
    ];
    configure(rows);
    const renderer = await renderDashboard();
    await press(renderer, 'dash-more-currencies');
    await press(renderer, 'dash-currency-row-AED');
    configure(rows.filter(({ id }) => id !== 'dubai'));
    await refresh(renderer);
    expect(byId(renderer, 'dash-currency-group-dubai')).toBeUndefined();
    expect(byId(renderer, 'dash-currency-row-GBP')).toBeDefined();

    mockAccountId = 'u2';
    configure([{ id: 'other', currency: 'EUR', balance: 52 }]);
    await act(async () => { renderer.update(<Dashboard />); });
    expect(byId(renderer, 'dash-currency-details')).toBeUndefined();
    expect(byId(renderer, 'dash-net-balance').props).toMatchObject({ currency: 'EUR', value: 52 });
  });

  it('drops the amount, currency link and open detail after an authoritative access failure', async () => {
    configure([
      { id: 'inr', currency: 'INR', balance: 20 },
      { id: 'aed', currency: 'AED', balance: -24 },
    ]);
    const renderer = await renderDashboard();
    await press(renderer, 'dash-more-currencies');
    jest.spyOn(dashboardReads, 'loadDashboardOverview').mockResolvedValueOnce({
      data: null, source: 'unavailable', fetchedAt: null, failure: 'access', authoritativeError: true,
    });
    await refresh(renderer);
    expect(byId(renderer, 'dash-net-balance')).toBeUndefined();
    expect(byId(renderer, 'dash-more-currencies')).toBeUndefined();
    expect(byId(renderer, 'dash-currency-details')).toBeUndefined();
  });
});
