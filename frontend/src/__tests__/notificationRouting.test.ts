import { notificationHref, parseNotificationRouteData } from '../notificationRouting';


const TRIP_ID = '12345678-1234-4678-9234-567812345678';
const SOURCE_ID = '87654321-4321-4765-8123-210987654321';

function payload(
  eventType: 'expense.created' | 'payment.recorded' | 'settlement.paid' | 'chat.message.created'
    | 'join.request.created' | 'join.request.approved' | 'join.request.rejected'
    | 'join.request.approved_for_admins' | 'join.request.rejected_for_admins' | 'join.member.joined'
    | 'payment_attempt.confirmation_requested' | 'payment_attempt.confirmed'
    | 'payment_attempt.not_received' | 'payment_attempt.review_closed',
  target: 'trip_expenses' | 'settle_up' | 'trip_chat' | 'trip_members'
    | 'trip_summary' | 'join_request',
  idKey: 'expenseId' | 'paymentId' | 'settlementId' | 'paymentAttemptId'
    | 'messageId' | 'requestId' | 'membershipChangeId',
) {
  return {
    payloadVersion: 1,
    eventKey: `${eventType}:${SOURCE_ID}`,
    eventType,
    tripId: TRIP_ID,
    target,
    sourceId: SOURCE_ID,
    [idKey]: SOURCE_ID,
  };
}

describe('notification routing', () => {
  it('maps typed activity to its exact trip destination', () => {
    expect(notificationHref(payload('expense.created', 'trip_expenses', 'expenseId')))
      .toBe(`/trip/${TRIP_ID}?tab=expenses&expenseId=${SOURCE_ID}`);
    expect(notificationHref(payload('payment.recorded', 'settle_up', 'paymentId')))
      .toBe(`/trip/${TRIP_ID}/settle-up?paymentId=${SOURCE_ID}`);
    expect(notificationHref(payload('settlement.paid', 'settle_up', 'settlementId')))
      .toBe(`/trip/${TRIP_ID}/settle-up?settlementId=${SOURCE_ID}`);
    for (const eventType of [
      'payment_attempt.confirmation_requested',
      'payment_attempt.confirmed',
      'payment_attempt.not_received',
      'payment_attempt.review_closed',
    ] as const) {
      expect(notificationHref(payload(eventType, 'settle_up', 'paymentAttemptId')))
        .toBe(`/trip/${TRIP_ID}/settle-up?paymentAttemptId=${SOURCE_ID}`);
    }
    expect(notificationHref(payload('chat.message.created', 'trip_chat', 'messageId')))
      .toBe(`/trip/${TRIP_ID}?tab=chat&messageId=${SOURCE_ID}`);
    expect(notificationHref(payload('join.request.created', 'trip_members', 'requestId')))
      .toBe(`/trip/${TRIP_ID}?tab=members&requestId=${SOURCE_ID}`);
    expect(notificationHref(payload('join.request.approved', 'trip_summary', 'requestId')))
      .toBe(`/trip/${TRIP_ID}`);
    expect(notificationHref(payload('join.request.rejected', 'join_request', 'requestId')))
      .toBe(`/join-trip?requestId=${SOURCE_ID}`);
  });

  it('keeps already-delivered legacy financial notification taps working', () => {
    expect(notificationHref({
      eventKey: 'expense.created:legacy-id', tripId: TRIP_ID, target: 'trip_expenses',
    })).toBe(`/trip/${TRIP_ID}?tab=expenses`);
  });

  it('opens Members for admin outcomes and direct joins and validates their IDs', () => {
    for (const eventType of ['join.request.approved_for_admins', 'join.request.rejected_for_admins'] as const) {
      const decision = payload(eventType, 'trip_members', 'requestId');
      expect(notificationHref(decision)).toBe(`/trip/${TRIP_ID}?tab=members`);
      expect(notificationHref({ ...decision, target: 'join_request' })).toBeNull();
    }
    const joined = payload('join.member.joined', 'trip_members', 'membershipChangeId');
    expect(notificationHref(joined)).toBe(`/trip/${TRIP_ID}?tab=members`);
    expect(notificationHref({ ...joined, membershipChangeId: TRIP_ID })).toBeNull();
    expect(notificationHref({ ...joined, requestId: SOURCE_ID })).toBeNull();
  });

  it('separates reviewed action identity from navigation source and accepts retained reviewed v1 keys', () => {
    const actionId = '11111111-1111-4111-9111-111111111111';
    const reviewed = { payloadVersion: 2, eventKey: `settlement.approval_requested:${actionId}`,
      eventId: actionId, eventType: 'settlement.approval_requested', tripId: TRIP_ID,
      target: 'settle_up', sourceId: SOURCE_ID, intentId: SOURCE_ID };
    expect(notificationHref(reviewed)).toBe(`/trip/${TRIP_ID}/settle-up?intentId=${SOURCE_ID}`);
    expect(notificationHref({ ...reviewed, eventId: 'malformed' })).toBeNull();
    expect(notificationHref({ ...reviewed, paymentAttemptId: SOURCE_ID })).toBeNull();
    const old = { ...payload('payment_attempt.confirmed', 'settle_up', 'paymentAttemptId'),
      eventKey: `payment_attempt.confirmed:${actionId}:${SOURCE_ID}` };
    expect(notificationHref(old)).toBe(`/trip/${TRIP_ID}/settle-up?paymentAttemptId=${SOURCE_ID}`);
    expect(notificationHref({ ...reviewed, eventType: 'financial_review.updated', eventKey: `financial_review.updated:${actionId}`,
      intentId: undefined, correctionId: SOURCE_ID })).toBe(`/trip/${TRIP_ID}/financial-review?correctionId=${SOURCE_ID}`);
  });

  it('rejects arbitrary URLs, malformed ids, and mismatched event contracts', () => {
    expect(parseNotificationRouteData(null)).toBeNull();
    expect(notificationHref({
      ...payload('expense.created', 'trip_expenses', 'expenseId'), tripId: '../profile',
    })).toBeNull();
    expect(notificationHref({
      ...payload('expense.created', 'trip_expenses', 'expenseId'), target: 'https://evil.test',
    })).toBeNull();
    expect(notificationHref({
      ...payload('expense.created', 'trip_expenses', 'expenseId'), target: 'trip_chat',
    })).toBeNull();
    expect(notificationHref({
      ...payload('expense.created', 'trip_expenses', 'expenseId'), expenseId: TRIP_ID,
    })).toBeNull();
    expect(notificationHref({
      ...payload('expense.created', 'trip_expenses', 'expenseId'), messageId: SOURCE_ID,
    })).toBeNull();
    expect(notificationHref({
      ...payload('expense.created', 'trip_expenses', 'expenseId'),
      eventKey: `payment.recorded:${SOURCE_ID}`,
    })).toBeNull();
    expect(notificationHref({
      payloadVersion: 99, eventKey: 'e1', tripId: TRIP_ID, target: 'settle_up',
    })).toBeNull();
  });
});
