import { CURRENCY_CATALOG } from '../currencies';
import { summarizeDashboardBalances } from '../dashboardBalances';

type Entry = {
  currency: string;
  balance: number;
  activity?: string;
  rowCurrency?: string;
  missing?: boolean;
};

function overview(entries: Entry[]) {
  const trips = entries.map((entry, index) => ({
    id: String(index), name: `Group ${index}`, currency: entry.currency, last_activity_at: entry.activity,
  }));
  const balances = Object.fromEntries(entries.flatMap((entry, index) => entry.missing
    ? [] : [[String(index), { currency: entry.rowCurrency ?? entry.currency, balance: entry.balance }]]));
  return { trips, balances };
}

const activity = (day: number) => `2026-12-${String(day).padStart(2, '0')}T00:00:00Z`;

describe('dashboard currency summary', () => {
  it('distinguishes a confirmed empty group list from unavailable data', () => {
    expect(summarizeDashboardBalances(null)).toEqual({
      primaryCurrency: null, primaryBalance: null, otherCurrencies: [],
    });
    expect(summarizeDashboardBalances(overview([]))).toEqual({
      primaryCurrency: 'INR', primaryBalance: 0, otherCurrencies: [],
    });
  });

  it('selects the most-used official currency across the full 10-group list, including settled groups', () => {
    const summary = summarizeDashboardBalances(overview([
      { currency: 'AED', balance: -1000, activity: activity(14) },
      { currency: 'SGD', balance: 56, activity: activity(13) },
      { currency: 'AED', balance: -874 },
      { currency: 'USD', balance: -120 },
      { currency: 'EUR', balance: 240 },
      { currency: 'GBP', balance: -65 },
      { currency: 'INR', balance: 10000 },
      { currency: 'INR', balance: -1896 },
      { currency: 'INR', balance: 0 },
      { currency: 'INR', balance: 0 },
    ]));
    expect(summary).toMatchObject({ primaryCurrency: 'INR', primaryBalance: 8104 });
    expect(Object.fromEntries(summary.otherCurrencies.map(({ currency, balance }) => [currency, balance])))
      .toEqual({ AED: -1874, USD: -120, EUR: 240, GBP: -65, SGD: 56 });
  });

  it('breaks primary ties with latest group activity, then currency code regardless of balance direction', () => {
    const rows = [
      { currency: 'INR', balance: -3, activity: activity(13) },
      { currency: 'INR', balance: 2, activity: activity(11) },
      { currency: 'AED', balance: 0, activity: activity(14) },
      { currency: 'AED', balance: 800, activity: 'invalid' },
    ];
    expect(summarizeDashboardBalances(overview(rows)).primaryCurrency).toBe('AED');
    rows[0].activity = activity(14);
    expect(summarizeDashboardBalances(overview([...rows].reverse())).primaryCurrency).toBe('AED');
    rows[0].activity = activity(15);
    expect(summarizeDashboardBalances(overview(rows)).primaryCurrency).toBe('INR');
  });

  it('orders detail currencies by latest open activity, falling back to settled activity for fully settled currencies', () => {
    const summary = summarizeDashboardBalances(overview([
      ...Array.from({ length: 3 }, () => ({ currency: 'INR', balance: 0 })),
      { currency: 'AED', balance: -40, activity: activity(2) },
      { currency: 'AED', balance: 0, activity: activity(14) },
      { currency: 'USD', balance: -2, activity: activity(10) },
      { currency: 'GBP', balance: 4 },
      { currency: 'GBP', balance: 0, activity: activity(13) },
      { currency: 'THB', balance: 0, activity: activity(11) },
      { currency: 'EUR', balance: 0, activity: activity(12) },
      { currency: 'JPY', balance: -2, activity: activity(10) },
    ]));
    expect(summary.otherCurrencies.map(({ currency }) => currency)).toEqual([
      'EUR', 'THB', 'JPY', 'USD', 'AED', 'GBP',
    ]);
  });

  it('rounds signed legacy values half up in whole major units across currencies', () => {
    const summary = summarizeDashboardBalances(overview([
      { currency: 'KWD', balance: -5.5 },
      { currency: 'KWD', balance: 1.5 },
      { currency: 'KWD', balance: -0.49 },
      { currency: 'JPY', balance: 125.5 },
    ]));
    expect(summary).toMatchObject({ primaryCurrency: 'KWD', primaryBalance: -4 });
    expect(summary.otherCurrencies[0]).toMatchObject({ currency: 'JPY', balance: 126 });
  });

  it('preserves exact safe totals even if an intermediate sum exceeds the safe-integer range', () => {
    const max = Number.MAX_SAFE_INTEGER;
    const rows = [max, 2, -max, -1].map((balance) => ({ currency: 'INR', balance }));
    expect(summarizeDashboardBalances(overview(rows)).primaryBalance).toBe(1);
    expect(summarizeDashboardBalances(overview([...rows].reverse())).primaryBalance).toBe(1);
    expect(summarizeDashboardBalances(overview(rows.slice(0, 2))).primaryBalance).toBeNull();
  });

  it.each([
    { currency: 'AED', balance: 0, missing: true },
    { currency: 'AED', balance: 10, rowCurrency: 'INR' },
    { currency: 'AED', balance: NaN },
    { currency: 'AED', balance: Infinity },
    { currency: 'AED', balance: Number.MAX_SAFE_INTEGER + 1 },
  ])('marks an invalid group balance unavailable without emitting a partial currency total (%j)', (bad) => {
    const result = summarizeDashboardBalances(overview([
      bad, { currency: 'AED', balance: 10 }, { currency: 'INR', balance: 4 },
    ]));
    expect(result).toMatchObject({
      primaryCurrency: 'AED', primaryBalance: null,
      otherCurrencies: [{ currency: 'INR', balance: 4 }],
    });
  });

  it('selects currencies from actual official group codes even when the balances are unavailable', () => {
    const { trips, balances } = overview([
      { currency: 'AED', balance: 0 }, { currency: 'AED', balance: 0 }, { currency: 'EUR', balance: 0 },
    ]);
    expect(summarizeDashboardBalances({ trips, balances: null })).toMatchObject({
      primaryCurrency: 'AED', primaryBalance: null, otherCurrencies: [{ currency: 'EUR', balance: null }],
    });
    expect(summarizeDashboardBalances({
      trips, balances: { ...balances, 'former-group': { currency: 'USD', balance: 887 } },
    }).otherCurrencies.map(({ currency }) => currency)).toEqual(['EUR']);
  });

  it('never falls back to INR for an unsupported group currency', () => {
    expect(summarizeDashboardBalances(overview([{ currency: 'NOT-A-CURRENCY', balance: 80 }])))
      .toEqual({ primaryCurrency: null, primaryBalance: null, otherCurrencies: [] });
  });

  it('reconciles totals across the entire currency catalog with repeated groups and reordered input', () => {
    const entries = CURRENCY_CATALOG.flatMap(({ code }, currencyIndex) =>
      Array.from({ length: currencyIndex % 5 + 1 }, (_, groupIndex) => ({
        currency: code,
        balance: (currencyIndex * (groupIndex + 7) * 137) % 1273 - 635,
        activity: activity(groupIndex + 1),
      })));
    const byCurrency = new Map<string, number>();
    for (const { currency, balance } of entries) {
      byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + balance);
    }
    const summarize = (rows: Entry[]) => {
      const { primaryCurrency, primaryBalance, otherCurrencies } = summarizeDashboardBalances(overview(rows));
      return Object.fromEntries([[primaryCurrency, primaryBalance],
        ...otherCurrencies.map(({ currency, balance }) => [currency, balance])]);
    };
    expect(summarize(entries)).toEqual(Object.fromEntries(byCurrency));
    expect(summarize([...entries].reverse())).toEqual(Object.fromEntries(byCurrency));
  });
});
