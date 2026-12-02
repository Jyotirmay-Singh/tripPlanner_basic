import { offlineStore } from '../offlineStore';

beforeEach(() => {
  offlineStore.setActiveAccount(null);
  offlineStore.setActiveAccount('account-a');
});
afterEach(() => { offlineStore.setActiveAccount(null); });

it('retains a detached confirmed read for the active web/iOS session', async () => {
  const snapshot = { payload: [{ id: 'a', name: 'Coast' }], fetchedAt: Date.now() };
  await offlineStore.putAccountReadSnapshot('account-a', 'trip_list', snapshot);
  snapshot.payload[0].name = 'Changed elsewhere';
  const restored = await offlineStore.getAccountReadSnapshot('account-a', 'trip_list');
  expect(restored?.payload).toEqual([{ id: 'a', name: 'Coast' }]);
  (restored!.payload as { name: string }[])[0].name = 'Changed by a reader';
  expect((await offlineStore.getAccountReadSnapshot('account-a', 'trip_list'))?.payload)
    .toEqual([{ id: 'a', name: 'Coast' }]);
});

it('clears reads on logout/account changes and rejects stale in-flight account writes', async () => {
  const snapshot = { payload: { trip: { id: 'a' } }, fetchedAt: Date.now() };
  await offlineStore.putTripReadBundle('account-a', 'a', snapshot);
  offlineStore.setActiveAccount('account-b');
  await expect(offlineStore.getTripReadBundle('account-a', 'a'))
    .rejects.toMatchObject({ code: 'account_mismatch' });
  await expect(offlineStore.putTripReadBundle('account-a', 'a', snapshot))
    .rejects.toMatchObject({ code: 'account_mismatch' });
  expect(await offlineStore.getTripReadBundle('account-b', 'a')).toBeNull();
  offlineStore.setActiveAccount('account-a');
  expect(await offlineStore.getTripReadBundle('account-a', 'a')).toBeNull();
  await offlineStore.putTripReadBundle('account-a', 'a', snapshot);
  offlineStore.setActiveAccount(null);
  offlineStore.setActiveAccount('account-a');
  expect(await offlineStore.getTripReadBundle('account-a', 'a')).toBeNull();
});

it('invalidates every read for a revoked group without erasing another group', async () => {
  const snapshot = { payload: { total: 250 }, fetchedAt: Date.now() };
  await offlineStore.putTripReadBundle('account-a', 'a', snapshot);
  await offlineStore.putReadSnapshot('account-a', 'a', 'spend', snapshot);
  await offlineStore.putTripReadBundle('account-a', 'b', snapshot);
  await offlineStore.removeTripReadData('account-a', 'a');
  expect(await offlineStore.getTripReadBundle('account-a', 'a')).toBeNull();
  expect(await offlineStore.getReadSnapshot('account-a', 'a', 'spend')).toBeNull();
  expect(await offlineStore.getTripReadBundle('account-a', 'b')).toEqual(snapshot);
});

it('does not retain private payment fields or enable offline mutations', async () => {
  await expect(offlineStore.putReadSnapshot('account-a', 'a', 'payments', {
    payload: { upi_id: 'private@upi' }, fetchedAt: Date.now(),
  })).rejects.toThrow('cannot be cached');
  expect(await offlineStore.getIdentity('account-a')).toBeNull();
  await expect(offlineStore.setExpenseProtocolVersion('account-a', 1))
    .rejects.toMatchObject({ code: 'unsupported' });
});
