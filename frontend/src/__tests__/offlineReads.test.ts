/* eslint-disable import/first */
import { Platform } from 'react-native';

jest.mock('../api', () => {
  const api = jest.fn();
  return { api,
    readExpenses: jest.fn(async (id: string) => ({ items: await api(`/trips/${id}/expenses`), complete: true })),
    ApiError: class ApiError extends Error {},
  };
});
jest.mock('../offlineStore', () => ({
  offlineStore: {
    getAccountReadSnapshot: jest.fn(), putAccountReadSnapshot: jest.fn(),
    getTripReadBundle: jest.fn(), putTripReadBundle: jest.fn(),
    removeTripReadData: jest.fn(),
  },
}));

import { api, readExpenses } from '../api';
import { offlineStore } from '../offlineStore';
import { loadDashboardOverview, loadTripList, loadTripReadBundle, refreshTripSettingsReads } from '../offlineReads';
import type { Snapshot } from '../offlineStore.shared';

const apiMock = api as jest.Mock;
const store = offlineStore as jest.Mocked<typeof offlineStore>;
const snapshots = new Map<string, Snapshot>();
const key = (accountId: string, kind: string) => `${accountId}:${kind}`;
const networkError = () => Object.assign(new Error('airplane mode'), { code: 'network' });
let originalPlatform: string;

const trip = {
  id: 'trip-1', name: 'Coast', code: 'SECRET', currency: 'INR', budget: 1000,
  owner_id: 'user-1', admin_ids: ['user-1'], user_ids: ['user-1'],
  members: [{ id: 'member-1', name: 'Ada', kind: 'individual', family_members: [],
    user_id: 'user-1', email: 'private@example.com', mobile_number: '+919999999999' }],
};
const expenses = [{ id: 'expense-1', amount: 250, currency: 'INR', category: 'Food',
  description: 'Lunch', note: 'Tea included', date: '25-09-26', paid_by_member_id: 'member-1',
  split_member_ids: ['member-1'] }];
const balances = { net: { 'member-1': 250 }, transfers: [], currency: 'INR',
  members: trip.members, per_person: [] };
const spend = { total: 250, count: 1, currency: 'INR', entities: [] };
const payments = [{ id: 'payment-1', from_member_id: 'member-1', to_member_id: 'member-2',
  amount: 100, currency: 'INR', created_at: '2026-09-25T10:00:00Z', note: 'Cash',
  transaction_reference: 'do-not-cache', upi_id: 'private@upi' }];

function online(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = {
    '/trips': [trip],
    '/trips/trip-1': trip,
    '/trips/trip-1/expenses': expenses,
    '/trips/trip-1/balances': balances,
    '/trips/trip-1/spend-summary': spend,
    '/trips/trip-1/payments': payments,
    ...overrides,
  };
  apiMock.mockImplementation((path: string) => {
    const response = responses[path];
    return response instanceof Error ? Promise.reject(response) : Promise.resolve(response);
  });
}

beforeEach(() => {
  originalPlatform = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  snapshots.clear();
  jest.clearAllMocks();
  store.putAccountReadSnapshot.mockImplementation(async (accountId, kind, snapshot) => {
    snapshots.set(key(accountId, kind), JSON.parse(JSON.stringify(snapshot)));
  });
  store.getAccountReadSnapshot.mockImplementation(async (accountId, kind) =>
    snapshots.get(key(accountId, kind)) ?? null);
  store.putTripReadBundle.mockImplementation(async (accountId, tripId, snapshot) => {
    snapshots.set(key(accountId, tripId), JSON.parse(JSON.stringify(snapshot)));
  });
  store.getTripReadBundle.mockImplementation(async (accountId, tripId) =>
    snapshots.get(key(accountId, tripId)) ?? null);
  store.removeTripReadData.mockImplementation(async (accountId, tripId) => {
    snapshots.delete(key(accountId, tripId));
  });
});

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
});

it('restores a complete trip after a simulated cold restart and keeps private fields out of the cache', async () => {
  online();
  expect((await loadTripList('user-1')).source).toBe('live');
  const live = await loadTripReadBundle('user-1', 'trip-1');
  expect(live.data?.trip).toEqual(trip); // Online presentation retains live contacts.
  const persisted = snapshots.get(key('user-1', 'trip-1'))!;
  expect(persisted.payload).toMatchObject({
    trip: { name: 'Coast', members: [{ name: 'Ada' }] },
    expenses: { version: 2, complete: true, items: [{ amount: 250, note: 'Tea included' }] }, balances: { net: { 'member-1': 250 } },
    spend: { total: 250 }, payments: [{ amount: 100, note: 'Cash' }],
  });
  expect(JSON.stringify(persisted.payload)).not.toMatch(/private@example|9999999999|private@upi|do-not-cache/);

  // No component state is reused: the second loader call can only read persisted snapshots.
  apiMock.mockRejectedValue(networkError());
  const restored = await loadTripReadBundle('user-1', 'trip-1');
  expect(restored.source).toBe('cache');
  expect(restored.fetchedAt).toBe(persisted.fetchedAt);
  expect(restored.data?.expenses).toEqual(expenses);
  expect(restored.data?.balances).toEqual(persisted.payload && (persisted.payload as any).balances);
  expect((await loadTripList('user-1')).data).toHaveLength(1);
});

it('hydrates an airplane-mode cold launch without waiting for API timeouts', async () => {
  online();
  await loadTripList('user-1');
  await loadTripReadBundle('user-1', 'trip-1');
  apiMock.mockClear();
  const [list, detail] = await Promise.all([
    loadTripList('user-1', true),
    loadTripReadBundle('user-1', 'trip-1', true),
  ]);
  expect(list.source).toBe('cache');
  expect(detail.source).toBe('cache');
  expect(apiMock).not.toHaveBeenCalled();
});

it('keeps the old complete financial snapshot after an incomplete refresh', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  const old = snapshots.get(key('user-1', 'trip-1'))!;
  online({
    '/trips/trip-1/expenses': [{ ...expenses[0], amount: 800 }],
    '/trips/trip-1/payments': networkError(),
  });
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result.source).toBe('cache');
  expect((result.data?.expenses as typeof expenses)[0].amount).toBe(250);
  expect(result.fetchedAt).toBe(old.fetchedAt);
  expect(store.putTripReadBundle).toHaveBeenCalledTimes(1);
});

it('refreshes the selected mode, balances, and payment metadata together after saving settings', async () => {
  online();
  await loadTripList('user-1');
  await loadTripReadBundle('user-1', 'trip-1');
  online({
    '/trips': [{ ...trip, simplify_debts: false }],
    '/trips/trip-1': { ...trip, simplify_debts: false },
    '/trips/trip-1/balances': { ...balances, settlement_projection: {
      enabled: true, settlement_mode: 'direct', routing: { algorithm: 'pairwise_v1' },
    } },
    '/trips/trip-1/payments': [{ ...payments[0], settlement_mode: 'direct' }],
  });
  expect(await refreshTripSettingsReads('user-1', 'trip-1')).toBe(true);
  const saved = (await loadTripReadBundle('user-1', 'trip-1', true)).data as any;
  expect(saved.trip.simplify_debts).toBe(false);
  expect(saved.balances.settlement_projection).toMatchObject({ enabled: true, settlement_mode: 'direct' });
  expect(saved.payments[0].settlement_mode).toBe('direct');
  expect((await loadTripList<any>('user-1', true)).data?.[0].simplify_debts).toBe(false);
});

it('invalidates old recommendations when a settings refresh fails', async () => {
  online();
  await loadTripList('user-1');
  await loadTripReadBundle('user-1', 'trip-1');
  apiMock.mockRejectedValue(networkError());
  expect(await refreshTripSettingsReads('user-1', 'trip-1')).toBe(false);
  expect((await loadTripReadBundle('user-1', 'trip-1', true)).data).toBeNull();
});

it('defaults legacy trip flags to enabled in saved copies', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  const saved = (await loadTripReadBundle('user-1', 'trip-1', true)).data as any;
  expect(saved.trip.simplify_debts).toBe(true);
});

it('shows unavailable rather than zero when a trip has no complete saved snapshot', async () => {
  apiMock.mockRejectedValue(networkError());
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result).toMatchObject({ data: null, source: 'unavailable', fetchedAt: null });
});

it.each([
  [500, 'Internal Server Error', 'The server could not load this view. Please try again shortly.'],
  [409, 'This group needs an admin review.', 'This group needs an admin review.'],
  [429, 'Too many requests', 'Too many requests. Wait a moment, then try again.'],
])('reports HTTP %s without calling it an offline failure', async (status, message, expected) => {
  online({ '/trips/trip-1': Object.assign(new Error(message), { code: 'http', status }) });
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result).toMatchObject({ data: null, source: 'unavailable', error: expected });
});

it('keeps a complete saved group available during a temporary server failure', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  online({ '/trips/trip-1': Object.assign(new Error('Internal Server Error'), { code: 'http', status: 500 }) });
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result.source).toBe('cache');
  expect(result.data?.trip).toMatchObject({ id: 'trip-1' });
});

it('purges older cached data for a group the account did not belong to', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  const savedKey = key('user-1', 'trip-1');
  const saved = snapshots.get(savedKey)!;
  const payload = saved.payload as { trip: Record<string, unknown> };
  snapshots.set(savedKey, { ...saved, payload: { ...payload, trip: { ...payload.trip, user_ids: ['different-user'] } } });
  const result = await loadTripReadBundle('user-1', 'trip-1', true);
  expect(result).toMatchObject({ data: null, source: 'unavailable' });
  expect(store.removeTripReadData).toHaveBeenCalledWith('user-1', 'trip-1');
});

it('does not reopen a cached trip after a confirmed access denial', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  online({ '/trips/trip-1': Object.assign(new Error('Forbidden'), { code: 'http', status: 403 }) });
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result).toMatchObject({ data: null, source: 'unavailable', authoritativeError: true });
  expect(store.removeTripReadData).toHaveBeenCalledWith('user-1', 'trip-1');
});

it('keeps the saved trip when a legacy community review blocks a read', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  online({ '/trips/trip-1/balances': Object.assign(new Error('Review the current terms'), {
    code: 'http', status: 403, detailCode: 'community_terms_required',
  }) });

  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result).toMatchObject({ data: null, source: 'unavailable', authoritativeError: true });
  expect(store.removeTripReadData).not.toHaveBeenCalled();
  expect(snapshots.has(key('user-1', 'trip-1'))).toBe(true);
});

it('never falls back to a saved dashboard after an authoritative 401', async () => {
  online();
  await loadDashboardOverview('user-1');
  apiMock.mockRejectedValue(Object.assign(new Error('expired'), { code: 'http', status: 401 }));
  const result = await loadDashboardOverview('user-1');
  expect(result).toMatchObject({ data: null, source: 'unavailable', authoritativeError: true });
});

it('drops cached read data for a trip removed from the authoritative list', async () => {
  online();
  await loadTripList('user-1');
  await loadTripReadBundle('user-1', 'trip-1');
  online({ '/trips': [] });
  await loadTripList('user-1');
  expect(store.removeTripReadData).toHaveBeenCalledWith('user-1', 'trip-1');
  expect((await loadTripList('user-1', true)).data).toEqual([]);
  expect((await loadTripReadBundle('user-1', 'trip-1', true)).data).toBeNull();
});

it('keeps the dashboard overview together when one balance refresh fails', async () => {
  online();
  const first = await loadDashboardOverview('user-1');
  expect(first.data?.balances?.['trip-1'].balance).toBe(250);
  const old = first.fetchedAt;
  online({ '/trips/trip-1/balances': networkError() });
  const stale = await loadDashboardOverview('user-1');
  expect(stale.source).toBe('cache');
  expect(stale.fetchedAt).toBe(old);
  expect(stale.data?.balances?.['trip-1'].balance).toBe(250);
});

it('retains confirmed web reads through a temporary connection failure', async () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  online();
  const live = await loadTripReadBundle('user-1', 'trip-1');
  apiMock.mockRejectedValue(networkError());
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result).toMatchObject({ source: 'cache', failure: 'offline', fetchedAt: live.fetchedAt });
  expect(result.data?.trip).toMatchObject({ id: 'trip-1' });
  expect(store.getTripReadBundle).toHaveBeenCalledWith('user-1', 'trip-1');
});

it('keeps successful live groups visible when their cache payload cannot be saved', async () => {
  online({ '/trips': [{ id: 'legacy-group', members: [] }] });
  expect(await loadTripList('user-1')).toMatchObject({
    source: 'live', data: [{ id: 'legacy-group' }], cacheError: true,
  });
});

it.each([
  ['network', undefined, 'offline'],
  ['timeout', undefined, 'offline'],
  ['http', 503, 'server'],
  ['http', 429, 'rate_limited'],
  ['http', 403, 'access'],
])('preserves %s/%s as %s on a dashboard without a saved copy', async (code, status, failure) => {
  apiMock.mockRejectedValue(Object.assign(new Error('read failed'), { code, status, retryAfterMs: 30_000 }));
  const result = await loadDashboardOverview('user-1');
  expect(result).toMatchObject({ data: null, source: 'unavailable', failure });
});

it('retains a server failure reason when it restores a saved dashboard', async () => {
  online();
  await loadDashboardOverview('user-1');
  apiMock.mockRejectedValue(Object.assign(new Error('server failed'), { code: 'http', status: 503 }));
  expect(await loadDashboardOverview('user-1')).toMatchObject({ source: 'cache', failure: 'server' });
});

it('does not hide a non-transient group-list rejection behind a cached dashboard', async () => {
  online();
  await loadDashboardOverview('user-1');
  apiMock.mockRejectedValue(Object.assign(new Error('Review your membership.'), { code: 'http', status: 409 }));
  expect(await loadDashboardOverview('user-1')).toMatchObject({
    source: 'unavailable', data: null, failure: 'other', error: 'Review your membership.',
  });
});


it('preserves legacy expense arrays and marks their totals unverified', async () => {
  snapshots.set(key('user-1', 'trip-1'), { payload: { trip, expenses, balances, spend, payments }, fetchedAt: 12 });
  const result = await loadTripReadBundle('user-1', 'trip-1', true);
  expect(result.data?.expenses).toEqual(expenses);
  expect(result.data?.expensesComplete).toBe(false);
  expect(store.putTripReadBundle).not.toHaveBeenCalled();
});

it('retains a complete bundle when a refreshed list lacks the completeness marker', async () => {
  online();
  await loadTripReadBundle('user-1', 'trip-1');
  (readExpenses as jest.Mock).mockResolvedValueOnce({ items: [{ ...expenses[0], amount: 900 }], complete: false });
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result.source).toBe('cache');
  expect(result.data?.expensesComplete).toBe(true);
  expect(result.data?.expenses).toEqual(expenses);
  expect(store.putTripReadBundle).toHaveBeenCalledTimes(1);
});

it('shows live unverified rows without replacing or inventing a complete cache', async () => {
  online();
  (readExpenses as jest.Mock).mockResolvedValueOnce({ items: expenses, complete: false });
  const result = await loadTripReadBundle('user-1', 'trip-1');
  expect(result.source).toBe('live');
  expect(result.data?.expensesComplete).toBe(false);
  expect(result.data?.expenses).toEqual(expenses);
  expect(store.putTripReadBundle).not.toHaveBeenCalled();
});

import { groupA, groupB, deferred } from './fixtures/fixedCategoryGroups';
import { buildCategorySummary } from '../categorySummary';
it('stores two reversed live group responses separately and restores only the requested account/group', async () => {
  const a = deferred(); const b = deferred();
  apiMock.mockImplementation((path: string) => {
    const id = path.split('/')[2];
    if (path.endsWith('/expenses')) return id === 'group-a' ? a.promise : b.promise;
    if (path.endsWith('/balances')) return Promise.resolve(balances);
    if (path.endsWith('/spend-summary')) return Promise.resolve(spend);
    if (path.endsWith('/payments')) return Promise.resolve([]);
    return Promise.resolve({ ...trip, id });
  });
  const liveA = loadTripReadBundle('user-1', 'group-a');
  const liveB = loadTripReadBundle('user-1', 'group-b');
  b.resolve(groupB); expect((await liveB).data?.expenses).toEqual(groupB);
  a.resolve(groupA); expect((await liveA).data?.expenses).toEqual(groupA);
  apiMock.mockClear();
  for (const [id, expected, totals] of [['group-a', groupA, { gross: 1500, refunds: 700, net: 800 }],
    ['group-b', groupB, { gross: 120, refunds: 5, net: 115 }]] as const) {
    const cached = await loadTripReadBundle('user-1', id, true);
    expect(cached).toMatchObject({ source: 'cache', data: { expensesComplete: true, trip: { id } } });
    expect(cached.data?.expenses).toEqual(expected);
    expect(buildCategorySummary(cached.data!.expenses as typeof groupA)).toMatchObject(totals);
    expect((cached.data!.expenses as typeof groupA).map((e) => [e.id, e.category])).toEqual(expected.map((e) => [e.id, e.category]));
    expect((await loadTripReadBundle('user-2', id, true)).data).toBeNull();
  }
  expect(apiMock).not.toHaveBeenCalled();
  expect(store.getTripReadBundle).toHaveBeenCalledWith('user-2', 'group-b');
});
