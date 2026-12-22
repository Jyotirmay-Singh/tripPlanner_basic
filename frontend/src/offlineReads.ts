import { ApiError, api, readExpenses } from './api';
import { isCommunityReviewError } from './communitySafety';
import { offlineStore } from './offlineStore';
import type { Snapshot, TripReadBundle } from './offlineStore.shared';
import { resolveUserTripBalance, type TripBalancePayload } from './tripBalance';

export type ReadResult<T> = {
  data: T | null;
  source: 'live' | 'cache' | 'unavailable';
  fetchedAt: number | null;
  error?: string;
  cacheError?: boolean;
  authoritativeError?: boolean;
  failure?: 'offline' | 'server' | 'rate_limited' | 'access' | 'other';
  retryAfterMs?: number;
};

export type DashboardOverview<TTrip> = {
  trips: TTrip[];
  balances: Record<string, { currency: string; balance: number }> | null;
};

export type CompleteTrip<TTrip, TExpense, TBalances, TSpend, TPayment> = {
  trip: TTrip;
  expenses: TExpense[];
  expensesComplete?: boolean;
  balances: TBalances;
  spend: TSpend;
  payments: TPayment[];
};

const request = <T,>(path: string) => api<T>(path, { timeoutMs: 10_000 });

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function pick(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isObject(value)) throw new Error('Invalid server read response');
  return Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]]));
}

const tripFields = [
  'id', 'name', 'code', 'start_date', 'end_date', 'travel_date', 'budget', 'currency',
  'last_activity_at', 'owner_id', 'admin_ids', 'user_ids', 'simplify_debts',
  'expense_settlement_activation_version', 'financial_write_guard_version', 'expense_settlement_schema_version',
] as const;
const memberFields = [
  'id', 'name', 'kind', 'family_members', 'family_member_ids',
  'family_member_user_ids', 'user_id',
] as const;
const expenseFields = [
  'id', 'amount', 'currency', 'original_amount', 'original_currency', 'category',
  'description', 'note', 'date', 'time', 'created_at', 'paid_by_member_id', 'split_member_ids',
  'created_by', 'has_receipt', 'receipt_id', 'shares', 'split_mode',
] as const;
const paymentFields = [
  'id', 'from_member_id', 'to_member_id', 'amount', 'currency', 'created_at',
  'recorded_by', 'note', 'settlement_policy_version', 'settlement_increment', 'source', 'settlement_mode',
] as const;

function sanitizeTrip(value: unknown): Record<string, unknown> {
  const trip = pick(value, tripFields);
  if (typeof trip.id !== 'string' || typeof trip.name !== 'string'
    || typeof trip.currency !== 'string' || !Array.isArray((value as Record<string, unknown>).members)) {
    throw new Error('Invalid group response');
  }
  trip.members = ((value as Record<string, unknown>).members as unknown[])
    .map((member) => pick(member, memberFields));
  trip.simplify_debts = trip.simplify_debts ?? true;
  return trip;
}

/** A saved routing change invalidates the old recommendations before refreshing saved views. */
export async function refreshTripSettingsReads(accountId: string, tripId: string): Promise<boolean> {
  await forgetTrip(accountId, tripId);
  const results = await Promise.allSettled([
    loadTripReadBundle(accountId, tripId), loadTripList(accountId),
  ]);
  return results.every((result) => result.status === 'fulfilled'
    && result.value.source === 'live' && !result.value.cacheError);
}

function sanitizeArray(value: unknown, fields: readonly string[]): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error('Invalid list response');
  return value.map((row) => pick(row, fields));
}

function sanitizeBalances(value: unknown): Record<string, unknown> {
  const balance = pick(value, ['net', 'transfers', 'currency', 'per_person', 'settlement_projection']);
  if (!isObject(value) || !Array.isArray(value.members) || !isObject(balance.net)
    || !Array.isArray(balance.transfers)) throw new Error('Invalid balances response');
  balance.members = value.members.map((member) => pick(member, memberFields));
  return balance;
}

function sanitizeSpend(value: unknown): Record<string, unknown> {
  const spend = pick(value, ['total', 'count', 'currency']);
  if (!isObject(value) || !Array.isArray(value.entities)) throw new Error('Invalid spend response');
  spend.entities = sanitizeArray(value.entities, [
    'entity_id', 'entity_type', 'name', 'paid', 'expense_count',
  ]);
  return spend;
}

function transient(error: unknown): boolean {
  if (!isApiError(error)) return true;
  return error.code === 'network' || error.code === 'timeout'
    || (error.code === 'http' && (error.status === 429 || (error.status ?? 0) >= 500));
}

function failureDetails(error: unknown): Pick<ReadResult<unknown>, 'failure' | 'retryAfterMs'> {
  if (isApiError(error)) {
    if (error.code === 'network' || error.code === 'timeout') return { failure: 'offline' };
    if (authoritativeError(error)) return { failure: 'access' };
    if (error.code === 'http' && error.status === 429) {
      return { failure: 'rate_limited', retryAfterMs: error.retryAfterMs };
    }
    if (error.code === 'http' && (error.status ?? 0) >= 500) return { failure: 'server' };
  }
  return { failure: 'other' };
}

export function readFailureTitle(result: Pick<ReadResult<unknown>, 'failure'> | null): string {
  switch (result?.failure) {
    case 'offline': return "You're offline";
    case 'server': return 'Reconnecting to server';
    case 'rate_limited': return 'Please wait a moment';
    case 'access': return 'Check your access';
    default: return 'Could not load this view';
  }
}

export function failedRead(error: unknown): ReadResult<never> {
  return { data: null, source: 'unavailable', fetchedAt: null,
    error: failureMessage(error), authoritativeError: authoritativeError(error), ...failureDetails(error) };
}

function authoritativeError(error: unknown): boolean {
  return isApiError(error) && error.code === 'http'
    && (error.status === 401 || error.status === 403 || error.status === 404);
}

function failureMessage(error: unknown): string {
  if (isApiError(error) && isCommunityReviewError(error)) return 'Account setup is required to open this group.';
  if (isApiError(error) && error.status === 403) return 'You no longer have access to this group.';
  if (isApiError(error) && error.status === 404) return 'This group is no longer available.';
  if (isApiError(error) && error.status === 401) return 'Sign in again to open this group.';
  if (isApiError(error) && error.code === 'http') {
    if ((error.status ?? 0) >= 500) return 'The server could not load this view. Please try again shortly.';
    if (error.status === 429) return 'Too many requests. Wait a moment, then try again.';
    return error.message || 'This view could not be loaded. Please try again.';
  }
  if (isApiError(error) && (error.code === 'network' || error.code === 'timeout')) {
    return 'Check your connection and try again. A saved copy will appear here after a successful refresh.';
  }
  return 'This view could not be loaded. Please try again.';
}

function isApiError(error: unknown): error is ApiError {
  return isObject(error) && typeof error.code === 'string';
}

export function normalizeExpenseSnapshot<T>(payload: unknown): { items: T[]; complete: boolean } {
  if (Array.isArray(payload)) return { items: payload as T[], complete: false };
  if (isObject(payload) && payload.version === 2 && Array.isArray(payload.items)) {
    return { items: payload.items as T[], complete: payload.complete === true };
  }
  throw new Error('Invalid saved expense list');
}

function normalizeBundle(payload: unknown): unknown {
  if (!isObject(payload) || !('expenses' in payload)) return payload;
  const expenses = normalizeExpenseSnapshot(payload.expenses);
  return { ...payload, expenses: expenses.items, expensesComplete: expenses.complete };
}

async function cached<T>(
  read: () => Promise<Snapshot | null>,
  error: unknown,
): Promise<ReadResult<T>> {
  if (!transient(error)) return failedRead(error);
  try {
    const snapshot = await read();
    if (snapshot) return { data: normalizeBundle(snapshot.payload) as T, source: 'cache',
      fetchedAt: snapshot.fetchedAt, ...failureDetails(error) };
  } catch {
    return { ...failedRead(error),
      error: 'Saved data could not be read on this device. Reconnect and try again.', cacheError: true };
  }
  return failedRead(error);
}

async function save(read: () => Promise<void>): Promise<boolean> {
  try { await read(); return true; } catch { return false; }
}

export async function loadTripList<TTrip>(
  accountId: string, preferCache = false,
): Promise<ReadResult<TTrip[]>> {
  if (preferCache) {
    return cached<TTrip[]>(
      () => offlineStore.getAccountReadSnapshot(accountId, 'trip_list'), { code: 'network' });
  }
  try {
    const response = await request<unknown>('/trips');
    if (!Array.isArray(response)) throw new Error('Invalid group list response');
    const trips = response as TTrip[];
    const fetchedAt = Date.now();
    const saved = await save(async () => {
      // A cache validation/storage failure must never discard a successful live response.
      const safeTrips = response.map(sanitizeTrip);
      const prior = await offlineStore.getAccountReadSnapshot(accountId, 'trip_list');
      if (prior && Array.isArray(prior.payload)) {
        const currentIds = new Set(safeTrips.map((item) => (item as { id: string }).id));
        for (const old of prior.payload) {
          if (isObject(old) && typeof old.id === 'string' && !currentIds.has(old.id)) {
            await forgetTrip(accountId, old.id);
          }
        }
      }
      await offlineStore.putAccountReadSnapshot(accountId, 'trip_list', {
        payload: safeTrips, fetchedAt,
      });
    });
    return { data: trips, source: 'live', fetchedAt, cacheError: !saved };
  } catch (error) {
    return cached<TTrip[]>(
      () => offlineStore.getAccountReadSnapshot(accountId, 'trip_list'), error);
  }
}

export async function loadDashboardOverview<TTrip>(
  accountId: string,
  preferCache = false,
): Promise<ReadResult<DashboardOverview<TTrip>>> {
  let list: ReadResult<TTrip[]>;
  try {
    list = await loadTripList<TTrip>(accountId, preferCache);
  } catch (error) {
    return cached(
      () => offlineStore.getAccountReadSnapshot(accountId, 'dashboard_overview'), error);
  }
  if (list.source !== 'live' || !list.data) {
    if (list.authoritativeError || (list.source === 'unavailable' && list.failure === 'other')) {
      return { ...list, data: null };
    }
    const previous = await cached<DashboardOverview<TTrip>>(
      () => offlineStore.getAccountReadSnapshot(accountId, 'dashboard_overview'),
      { code: 'network' });
    if (previous.data) return { ...previous, failure: list.failure, retryAfterMs: list.retryAfterMs };
    return { data: list.data ? { trips: list.data, balances: null } : null,
      source: list.source, fetchedAt: list.fetchedAt, error: list.error,
      cacheError: list.cacheError, failure: list.failure, retryAfterMs: list.retryAfterMs };
  }
  const trips = list.data;
  const results = await Promise.allSettled(trips.map((trip) => {
    const id = (trip as { id: string }).id;
    return request<TripBalancePayload>(`/trips/${id}/balances`);
  }));
  const balances: DashboardOverview<TTrip>['balances'] = {};
  const failures: unknown[] = [];
  const inaccessibleTrips = new Map<string, boolean>();
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      failures.push(result.reason);
      if (isApiError(result.reason) && (result.reason.status === 403 || result.reason.status === 404)) {
        inaccessibleTrips.set((trips[index] as { id: string }).id, !isCommunityReviewError(result.reason));
      }
      return;
    }
    try {
      const balance = resolveUserTripBalance(result.value, accountId);
      if (balance === null) throw new Error('Personal balance could not be resolved');
      balances[(trips[index] as { id: string }).id] = {
        currency: result.value.currency || (trips[index] as { currency: string }).currency,
        balance,
      };
    } catch (error) { failures.push(error); }
  });
  if (failures.length) {
    for (const [tripId, forget] of inaccessibleTrips) {
      if (forget) await forgetTrip(accountId, tripId);
    }
    const failed = failures.find(authoritativeError) ?? failures[0];
    if (authoritativeError(failed)) {
      if (isApiError(failed) && failed.status === 401) {
        return { data: null, source: 'unavailable', fetchedAt: null,
          error: failureMessage(failed), authoritativeError: true, ...failureDetails(failed) };
      }
      const visibleTrips = trips.filter((trip) =>
        !inaccessibleTrips.has((trip as { id: string }).id));
      return { data: { trips: visibleTrips, balances: null }, source: 'live',
        fetchedAt: list.fetchedAt, error: failureMessage(failed), cacheError: list.cacheError,
        ...failureDetails(failed) };
    }
    const previous = await cached<DashboardOverview<TTrip>>(
      () => offlineStore.getAccountReadSnapshot(accountId, 'dashboard_overview'), failed);
    if (previous.data) return previous;
    return { data: { trips, balances: null }, source: 'live', fetchedAt: list.fetchedAt,
      error: 'Connect and refresh to see your confirmed balance.', cacheError: list.cacheError,
      ...failureDetails(failed) };
  }
  const fetchedAt = Date.now();
  const overview = { trips, balances };
  const saved = await save(() => offlineStore.putAccountReadSnapshot(accountId,
    'dashboard_overview', { payload: { trips: trips.map(sanitizeTrip),
      balances }, fetchedAt }));
  return { data: overview, source: 'live', fetchedAt, cacheError: list.cacheError || !saved };
}

async function forgetTrip(accountId: string, tripId: string): Promise<void> {
  try {
    await offlineStore.removeTripReadData(accountId, tripId);
    for (const kind of ['trip_list', 'dashboard_overview'] as const) {
      const snapshot = await offlineStore.getAccountReadSnapshot(accountId, kind);
      if (!snapshot) continue;
      if (kind === 'trip_list' && Array.isArray(snapshot.payload)) {
        await offlineStore.putAccountReadSnapshot(accountId, kind, {
          ...snapshot,
          payload: snapshot.payload.filter((trip) => isObject(trip) && trip.id !== tripId),
        });
      } else if (kind === 'dashboard_overview' && isObject(snapshot.payload)
        && Array.isArray(snapshot.payload.trips)) {
        const balances = isObject(snapshot.payload.balances)
          ? { ...snapshot.payload.balances } : null;
        if (balances) delete balances[tripId];
        await offlineStore.putAccountReadSnapshot(accountId, kind, {
          ...snapshot,
          payload: { trips: snapshot.payload.trips.filter((trip) => isObject(trip)
            && trip.id !== tripId), balances },
        });
      }
    }
  } catch { /* Keep the confirmed access error authoritative for this screen. */ }
}

export async function loadTripReadBundle<TTrip, TExpense, TBalances, TSpend, TPayment>(
  accountId: string,
  tripId: string,
  preferCache = false,
): Promise<ReadResult<CompleteTrip<TTrip, TExpense, TBalances, TSpend, TPayment>>> {
  async function readMemberBundle() {
    const snapshot = await offlineStore.getTripReadBundle(accountId, tripId);
    const payload = snapshot?.payload;
    const trip = isObject(payload) && isObject(payload.trip) ? payload.trip : null;
    // Earlier builds could save full nonmember groups while browsing as an app admin.
    if (Array.isArray(trip?.user_ids) && !trip.user_ids.includes(accountId)) {
      await forgetTrip(accountId, tripId);
      return null;
    }
    return snapshot;
  }
  if (preferCache) {
    return cached(readMemberBundle, { code: 'network' });
  }
  const paths = [
    `/trips/${tripId}`,
    `/trips/${tripId}/expenses`,
    `/trips/${tripId}/balances`,
    `/trips/${tripId}/spend-summary`,
    `/trips/${tripId}/payments`,
  ];
  const results = await Promise.allSettled(paths.map((path, index) => index === 1 ? readExpenses(tripId) : request<unknown>(path)));
  const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    .map((result) => result.reason);
  const accessFailure = failures.find((error) => isApiError(error) && error.status === 401)
    ?? failures.find((error) => isApiError(error) && authoritativeError(error) && !isCommunityReviewError(error))
    ?? failures.find(authoritativeError);
  if (accessFailure) {
    if (isApiError(accessFailure) && !isCommunityReviewError(accessFailure)
      && (accessFailure.status === 403 || accessFailure.status === 404)) {
      await forgetTrip(accountId, tripId);
    }
    return { data: null, source: 'unavailable', fetchedAt: null,
      error: failureMessage(accessFailure), authoritativeError: true, ...failureDetails(accessFailure) };
  }
  if (failures.length) {
    return cached(readMemberBundle, failures[0]);
  }
  try {
    const values = results.map((result) => (result as PromiseFulfilledResult<unknown>).value);
    const expenseRead = values[1] as { items: unknown[]; complete: boolean };
    if (!Array.isArray(expenseRead.items)) throw new Error('Invalid expense list');
    if (!expenseRead.complete) {
      const previous = await cached<CompleteTrip<TTrip, TExpense, TBalances, TSpend, TPayment>>(
        () => offlineStore.getTripReadBundle(accountId, tripId), { code: 'network' });
      if (previous.data?.expensesComplete) return previous;
    }
    const rawBundle = {
      trip: values[0], expenses: expenseRead.items, expensesComplete: expenseRead.complete, balances: values[2],
      spend: values[3], payments: values[4],
    };
    const fetchedAt = Date.now();
    const saved = !expenseRead.complete || await save(() => offlineStore.putTripReadBundle(accountId, tripId, {
      payload: {
        trip: sanitizeTrip(values[0]),
        expenses: { version: 2, complete: true, items: sanitizeArray(expenseRead.items, expenseFields) },
        balances: sanitizeBalances(values[2]),
        spend: sanitizeSpend(values[3]),
        payments: sanitizeArray(values[4], paymentFields),
      } satisfies TripReadBundle,
      fetchedAt,
    }));
    return { data: rawBundle as CompleteTrip<TTrip, TExpense, TBalances, TSpend, TPayment>,
      source: 'live', fetchedAt, cacheError: !saved };
  } catch (error) {
    return cached(() => offlineStore.getTripReadBundle(accountId, tripId), error);
  }
}
