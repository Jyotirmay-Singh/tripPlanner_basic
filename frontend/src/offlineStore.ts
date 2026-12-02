import {
  OfflineStoreError,
  safeSnapshotJson,
  type OfflineStore,
  type Snapshot,
} from './offlineStore.shared';

// Web/iOS retain sanitized reads only for this signed-in session. Nothing is written to
// browser storage, and switching accounts/logout drops every retained read. Metro keeps
// using the encrypted, persistent offlineStore.android.ts on Android.
let activeAccountId: string | null = null;
const reads = new Map<string, Snapshot>();
const readKey = (tripId: string | null, kind: string) => JSON.stringify([tripId, kind]);
const MAX_READ_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function assertAccount(accountId: string): void {
  if (!accountId || accountId !== activeAccountId) throw new OfflineStoreError('account_mismatch');
}

function read(accountId: string, key: string): Snapshot | null {
  assertAccount(accountId);
  const snapshot = reads.get(key);
  if (!snapshot) return null;
  if (Date.now() - snapshot.fetchedAt > MAX_READ_AGE_MS || Date.now() < snapshot.fetchedAt) {
    reads.delete(key);
    return null;
  }
  return { ...snapshot, payload: JSON.parse(safeSnapshotJson(snapshot.payload)) };
}

function write(accountId: string, key: string, snapshot: Snapshot): void {
  assertAccount(accountId);
  reads.set(key, { ...snapshot, payload: JSON.parse(safeSnapshotJson(snapshot.payload)) });
}

export const offlineStore: OfflineStore = {
  setActiveAccount(accountId) {
    if (accountId !== activeAccountId) reads.clear();
    activeAccountId = accountId;
  },
  getIdentity: async () => null,
  saveIdentity: async () => {},
  getExpenseProtocolVersion: async () => 0,
  setExpenseProtocolVersion: async () => { throw new OfflineStoreError('unsupported'); },
  getPaymentProtocolVersion: async () => 0,
  setPaymentProtocolVersion: async () => { throw new OfflineStoreError('unsupported'); },
  getTripSnapshot: async (accountId, tripId) => read(accountId, readKey(tripId, 'trip')),
  putTripSnapshot: async (accountId, tripId, snapshot) => write(accountId, readKey(tripId, 'trip'), snapshot),
  getTripReadBundle: async (accountId, tripId) => read(accountId, readKey(tripId, 'bundle')),
  putTripReadBundle: async (accountId, tripId, snapshot) => write(accountId, readKey(tripId, 'bundle'), snapshot),
  async removeTripReadData(accountId, tripId) {
    assertAccount(accountId);
    for (const key of reads.keys()) if (JSON.parse(key)[0] === tripId) reads.delete(key);
  },
  getAccountReadSnapshot: async (accountId, kind) => read(accountId, readKey(null, kind)),
  putAccountReadSnapshot: async (accountId, kind, snapshot) => write(accountId, readKey(null, kind), snapshot),
  getReadSnapshot: async (accountId, tripId, kind) => read(accountId, readKey(tripId, kind)),
  putReadSnapshot: async (accountId, tripId, kind, snapshot) => write(accountId, readKey(tripId, kind), snapshot),
  enqueueOutbox: async () => { throw new OfflineStoreError('unsupported'); },
  listOutbox: async () => [],
  updateOutbox: async () => { throw new OfflineStoreError('unsupported'); },
  getSyncMeta: async () => null,
  putSyncMeta: async () => { throw new OfflineStoreError('unsupported'); },
  replaceReviewExpense: async () => { throw new OfflineStoreError('unsupported'); },
  replaceReviewPayment: async () => { throw new OfflineStoreError('unsupported'); },
  discardReviewExpense: async () => { throw new OfflineStoreError('unsupported'); },
  discardReviewPayment: async () => { throw new OfflineStoreError('unsupported'); },
  pendingCount: async () => 0,
  async pruneRetainedData(accountId, now) {
    assertAccount(accountId);
    for (const [key, snapshot] of reads) {
      if (now - snapshot.fetchedAt > MAX_READ_AGE_MS || now < snapshot.fetchedAt) reads.delete(key);
    }
  },
  async purgeAccount(accountId) {
    if (accountId === activeAccountId) reads.clear();
  },
};
