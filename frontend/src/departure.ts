import type { DepartureBlocker, TripDeletionAction, TripDeletionImpact } from './api';
import { roundWholeMoney } from './currencies';
import { formatMoney } from './format';


export const TRIP_ACTION_LABELS: Record<TripDeletionAction, string> = {
  keep: 'Keep',
  leave: 'Leave',
  dissolve_family: 'Dissolve family',
};

const BLOCKER_MESSAGES = new Map([
  ['membership_unsettled', 'Settle the balance before leaving.'],
  ['ledger_reconciliation_required', 'Ask the group owner to review the balance.'],
  ['eligibility_changed', 'Ask the group owner to check your member link.'],
  ['active_payment_attempt', 'A UPI payment is pending.'],
  ['owner_trip_requires_deletion', 'No one can take ownership.'],
  ['ownership_transfer_required', 'Transfer ownership before leaving.'],
  ['family_dissolution_rejected', 'Another member is still linked to this family.'],
]);

export function departureBlockerMessage(blocker: DepartureBlocker): string {
  return BLOCKER_MESSAGES.get(blocker.code) ?? blocker.message;
}

export function selectedTripsRequireAcknowledgement(
  trips: TripDeletionImpact[],
  actions: Record<string, TripDeletionAction>,
): boolean {
  return trips.some((trip) => (actions[trip.trip_id] ?? 'keep') === 'keep' && !trip.settled);
}

export function positionLabel(value: string | null, currency: string): string {
  const numeric = Number(value ?? '0');
  return formatMoney(numeric, {
    currency,
    currencyDisplay: 'code',
    signed: roundWholeMoney(numeric) > 0,
  });
}

export function primaryResolution(blockers: DepartureBlocker[]): DepartureBlocker | null {
  const priority = ['resolve_payment', 'settle_up', 'delete_trip_first', 'review_membership'];
  for (const resolution of priority) {
    const blocker = blockers.find((item) => item.resolution === resolution);
    if (blocker) return blocker;
  }
  return blockers[0] ?? null;
}

export function normalizedTripDeletionName(name: string): string {
  return name.trim().toLowerCase();
}
