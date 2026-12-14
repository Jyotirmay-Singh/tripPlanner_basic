import { currencyDefinition } from './currencies';
import type { DashboardOverview } from './offlineReads';
import { moneyUnits } from './tripBalance';

type DashboardGroup = {
  id: string;
  name: string;
  currency: string;
  last_activity_at?: string;
};

export type DashboardCurrencyBalance = {
  currency: string;
  balance: number | null;
  groups: { id: string; name: string; balance: number | null }[];
};

type DashboardBalanceSummary = {
  primaryCurrency: string | null;
  primaryBalance: number | null;
  otherCurrencies: DashboardCurrencyBalance[];
};

type CurrencyBucket = DashboardCurrencyBalance & {
  total: bigint;
  complete: boolean;
  latestActivity: number;
  latestOpenActivity: number | null;
};

const unavailable: DashboardBalanceSummary = {
  primaryCurrency: null, primaryBalance: null, otherCurrencies: [],
};
const oldest = Number.NEGATIVE_INFINITY;

function supportedCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return currencyDefinition(code).code === code ? code : null;
}

export function summarizeDashboardBalances(
  overview: DashboardOverview<DashboardGroup> | null | undefined,
): DashboardBalanceSummary {
  if (!overview) return unavailable;
  if (overview.trips.length === 0) {
    return { primaryCurrency: 'INR', primaryBalance: 0, otherCurrencies: [] };
  }

  const buckets = new Map<string, CurrencyBucket>();
  for (const trip of overview.trips) {
    const currency = supportedCode(trip.currency);
    if (!currency) return unavailable;
    let bucket = buckets.get(currency);
    if (!bucket) {
      bucket = {
        currency, balance: null, groups: [], total: 0n, complete: true,
        latestActivity: oldest, latestOpenActivity: null,
      };
      buckets.set(currency, bucket);
    }

    const row = overview.balances?.[trip.id];
    const units = row && supportedCode(row.currency) === currency
      ? moneyUnits(row.balance, currency) : null;
    const balance = units !== null && Number.isSafeInteger(units) ? units : null;
    const parsedActivity = Date.parse(trip.last_activity_at ?? '');
    const activity = Number.isFinite(parsedActivity) ? parsedActivity : oldest;
    bucket.groups.push({ id: trip.id, name: trip.name, balance });
    bucket.latestActivity = Math.max(bucket.latestActivity, activity);
    if (balance === null) {
      bucket.complete = false;
    } else {
      // Intermediate sums can exceed the safe range even when the final net does not.
      bucket.total += BigInt(balance);
      if (balance !== 0) bucket.latestOpenActivity = Math.max(bucket.latestOpenActivity ?? oldest, activity);
    }
  }

  const ranked = [...buckets.values()].sort((a, b) =>
    b.groups.length - a.groups.length || b.latestActivity - a.latestActivity
    || a.currency.localeCompare(b.currency));
  const [primary, ...others] = ranked;
  for (const bucket of ranked) {
    const value = Number(bucket.total);
    if (bucket.complete && Number.isSafeInteger(value)) bucket.balance = value;
  }
  const otherCurrencies = others.sort((a, b) =>
    (b.latestOpenActivity ?? b.latestActivity) - (a.latestOpenActivity ?? a.latestActivity)
    || a.currency.localeCompare(b.currency))
    .map(({ currency, balance, groups }) => ({ currency, balance, groups }));

  return { primaryCurrency: primary.currency, primaryBalance: primary.balance, otherCurrencies };
}
