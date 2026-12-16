import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  View,
  StyleSheet,
  Modal,
  Pressable,
  Platform,
  ScrollView,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  deletePayment,
  editPayment,
  getPaymentAttemptReviewOptions,
  listPaymentAttempts,
  recordPayment,
  updatePaymentAttemptRecipient,
} from '../../../src/api';
import { failedRead, loadTripReadBundle, readFailureTitle, type CompleteTrip, type ReadResult } from '../../../src/offlineReads';
import OfflineReadStatus from '../../../src/OfflineReadStatus';
import { offlineStore } from '../../../src/offlineStore';
import {
  capturePayment, listPendingPayments, makePaymentOutboxItem, paymentCaptureActive,
  type PendingPayment,
} from '../../../src/offlinePayments';
import { pendingStatusLabel } from '../../../src/offlineExpenses';
import { pendingDisplay, pendingMemberName } from '../../../src/pendingDisplay';
import { syncCoordinator } from '../../../src/syncWorker';
import { useAuth } from '../../../src/AuthContext';
import { useTheme } from '../../../src/ThemeContext';
import { SPACING, RADIUS } from '../../../src/theme';
import T from '../../../src/T';
import ConfirmModal from '../../../src/ConfirmModal';
import { memberDisplayNames } from '../../../src/displayNames';
import {
  canInitiateUpiPayment,
  canRecordPayment,
  canReviewUpiAttempt,
} from '../../../src/permissions';
import type { RoleTrip } from '../../../src/permissions';
import UpiPaymentSheet from '../../../src/UpiPaymentSheet';
import PaymentReviewSheet from '../../../src/PaymentReviewSheet';
import type { Transfer } from '../../../src/settlements';
import {
  activePaymentAttemptForDirection,
  validatePaymentAmount,
} from '../../../src/payments';
import type { Payment, PaymentAttempt, PaymentAttemptRecipientUpdate, PaymentAttemptReviewOptions } from '../../../src/payments';
import {
  currentSuggestedAmount,
} from '../../../src/settlementProjection';
import type { BalanceResponse } from '../../../src/settlementProjection';
import { formatMoney } from '../../../src/format';
import { formatIST } from '../../../src/istTime';
import { guardedTrip } from '../../../src/financialReview';
import { publishFinancialChange } from '../../../src/financialRefresh';
import ReviewedSettlementHub from '../../../src/ReviewedSettlementHub';
import useFinancialRefresh from '../../../src/useFinancialRefresh';
import { currencyAmountPlaceholder } from '../../../src/currencies';
import {
  Screen, Card, Button, Icon, IconButton, Input, EmptyState, AmountText, SkeletonCard, useToast,
} from '../../../src/ui';
import { KeyboardAvoidingView } from '../../../src/KeyboardController';

type Member = {
  id: string;
  name: string;
  kind: string;
  family_members?: string[];
  family_member_ids?: string[];
  user_id?: string | null;
  family_member_user_ids?: (string | null)[];
};
type Balances = BalanceResponse<Member>;
type Trip = RoleTrip & { id: string; name: string; currency: string; members: Member[]; simplify_debts?: boolean;
  expense_settlement_activation_version?: number; financial_write_guard_version?: number };
type CloseReviewDraft = { scope: string; attempt: PaymentAttempt; reason: string; error?: string };

const attemptStatusLabel = (status: PaymentAttempt['status']) => ({
  initiated: 'Waiting for payer',
  awaiting_confirmation: 'Confirmation requested',
  needs_review: 'Needs review',
  settled_recipient_confirmed: 'Recipient confirmed',
  canceled: 'Not paid',
  closed: 'Review closed',
  expired: 'Expired',
  voided: 'Payment removed',
}[status]);

function attemptExplanation(attempt: PaymentAttempt, guarded: boolean): string {
  switch (attempt.status) {
    case 'initiated':
      return 'The handoff was saved, but the payer has not reported a completed payment.';
    case 'awaiting_confirmation':
      return `The payer reported payment. ${attempt.selected_recipient_name_snapshot} must confirm receipt before the balance changes.`;
    case 'needs_review':
      if (guarded) return 'Review this older report against the payment history.';
      if (attempt.reason === 'no_current_payable') {
        return 'No payment was posted. Open the review to check the current balance and recorded payments.';
      }
      return attempt.reason === 'recipient_reported_not_received'
        ? 'The payment was reported as not received. The review is open for confirmation or closure.'
        : 'The reported payment is open for review.';
    case 'settled_recipient_confirmed':
      return 'Receipt was confirmed and one linked payment was added to the ledger.';
    case 'canceled':
      return 'The payer canceled before reporting payment. No balance changed.';
    case 'closed':
      return 'The review was closed without posting to the ledger.';
    case 'expired':
      return 'The unresolved attempt expired after 24 hours. No balance changed.';
    case 'voided':
      return 'The linked ledger payment was removed; the confirmation audit remains.';
  }
}

export default function SettleUp() {
  const params = useLocalSearchParams<{
    id: string; paymentId?: string; settlementId?: string; paymentAttemptId?: string;
    reviewId?: string; intentId?: string;
  }>();
  const {
    id,
    paymentId: notificationPaymentId,
    paymentAttemptId: notificationPaymentAttemptId,
    reviewId,
  } = params;
  const router = useRouter();
  const { user, sessionMode } = useAuth();
  const reviewScope = JSON.stringify([user?.id, id]);
  const activeReviewScope = useRef<string | null>(reviewScope);
  const reviewRequest = useRef<{ scope: string } | null>(null);
  const { colors } = useTheme();
  const toast = useToast();
  const [storedBal, setBal] = useState<Balances | null>(null);
  const [storedPayments, setPayments] = useState<Payment[] | null>(null);
  const [storedAttempts, setAttempts] = useState<PaymentAttempt[] | null>(null);
  const [storedTrip, setTrip] = useState<Trip | null>(null);
  const [storedRead, setRead] = useState<ReadResult<CompleteTrip<Trip, unknown, Balances, unknown, Payment>> | null>(null);
  const [storedPending, setStoredPending] = useState<{
    accountId: string; rows: PendingPayment[]; error: boolean;
  } | null>(null);
  const [storedPaymentProtocol, setStoredPaymentProtocol] = useState<{
    accountId: string; version: number;
  } | null>(null);
  const [readAccountId, setReadAccountId] = useState<string | null>(null);
  const loadGeneration = useRef(0);
  const modalAccountId = useRef(user?.id);
  const bal = readAccountId === user?.id ? storedBal : null;
  const payments = readAccountId === user?.id ? storedPayments : null;
  const attempts = readAccountId === user?.id && storedTrip?.id === id ? storedAttempts : null;
  const trip = readAccountId === user?.id ? storedTrip : null;
  const read = readAccountId === user?.id ? storedRead : null;
  const pending = storedPending && storedPending.accountId === user?.id ? storedPending.rows : [];
  const pendingError = !!storedPending && storedPending.accountId === user?.id && storedPending.error;
  const paymentProtocolReady = !!storedPaymentProtocol && storedPaymentProtocol.accountId === user?.id
    && storedPaymentProtocol.version === 1;
  const [paymentBusy, setBusy] = useState(false);
  const [reviewingScope, setReviewingScope] = useState<string | null>(null);
  const busy = paymentBusy || reviewingScope === reviewScope;
  const [closeDraft, setCloseDraft] = useState<CloseReviewDraft | null>(null);
  const closeReview = closeDraft?.scope === reviewScope ? closeDraft : null;
  const [reviewTarget, setReviewTarget] = useState<{ scope: string; attempt: PaymentAttempt } | null>(null);
  const [reviewResult, setReviewResult] = useState<{
    target: NonNullable<typeof reviewTarget>; options: PaymentAttemptReviewOptions | null; error: string | null;
  } | null>(null);
  const activeReview = reviewTarget?.scope === reviewScope ? reviewTarget : null;
  const reviewDetails = activeReview && reviewResult?.target === activeReview ? reviewResult : null;
  const [storedLoadError, setLoadError] = useState<string | null>(null);
  const loadError = readAccountId === user?.id ? storedLoadError : null;
  const [handoff, setHandoff] = useState<
    | null
    | {
        fromId: string;
        fromName: string;
        toId: string;
        toName: string;
        amount: number;
        attempt?: PaymentAttempt;
      }
  >(null);

  // The amount editor (record OR edit); when set, its Modal is mounted fresh.
  const [editor, setEditor] = useState<
    | null
    | { mode: 'record' | 'edit'; fromId: string; toId: string; fromName: string; toName: string;
        initial: number; max: number; paymentId?: string; note?: string; originalAmount?: number;
        amountLocked?: boolean; transfer?: Transfer; fetchedAt?: number;
        clientMutationId?: string; queuedAt?: number }
  >(null);
  // The shared themed guard-rail (native Alert renders no buttons on web).
  const [confirm, setConfirm] = useState<
    | null
    | { title: string; message?: string; yesLabel: string; yesVariant: 'primary' | 'destructive';
        onYes: () => void; yesId?: string }
  >(null);

  useEffect(() => {
    if (modalAccountId.current === user?.id) return;
    modalAccountId.current = user?.id;
    setEditor(null);
    setConfirm(null);
    setHandoff(null);
  }, [user?.id]);

  useEffect(() => {
    activeReviewScope.current = reviewScope;
    setCloseDraft(null);
    setReviewTarget(null);
    return () => { activeReviewScope.current = null; };
  }, [reviewScope]);

  useEffect(() => {
    if (!activeReview || sessionMode === 'offline') return;
    const request = new AbortController();
    getPaymentAttemptReviewOptions(id, activeReview.attempt.id, request.signal)
      .then(options => {
        if (!request.signal.aborted) setReviewResult({ target: activeReview, options, error: null });
      })
      .catch(error => {
        if (!request.signal.aborted) setReviewResult({ target: activeReview, options: null,
          error: error instanceof Error ? error.message : 'Could not load payment review.' });
      });
    return () => request.abort();
  }, [activeReview, id, sessionMode]);

  const load = useCallback(async (
    { preferCache = false, refreshAttempts = true }: { preferCache?: boolean; refreshAttempts?: boolean } = {},
  ) => {
    if (!user?.id || !id) return;
    const generation = ++loadGeneration.current;
    try {
      setLoadError(null);
      const [bundle, attemptResult, protocolVersion] = await Promise.all([
        loadTripReadBundle<Trip, unknown, Balances, unknown, Payment>(
          user.id, id, preferCache,
        ),
        refreshAttempts && !preferCache ? listPaymentAttempts(id).catch(() => null) : Promise.resolve(null),
        paymentCaptureActive() ? offlineStore.getPaymentProtocolVersion(user.id).catch(() => 0)
          : Promise.resolve(0),
      ]);
      const pendingResult = await listPendingPayments(user.id, id,
        bundle.data?.payments.map((payment) => payment.id) ?? [])
        .then((rows) => ({ rows, error: false }))
        .catch(() => ({ rows: [] as PendingPayment[], error: true }));
      if (generation !== loadGeneration.current) return;
      setReadAccountId(user.id);
      setStoredPending({ accountId: user.id, ...pendingResult });
      setStoredPaymentProtocol({ accountId: user.id, version: protocolVersion });
      setRead(bundle);
      if (refreshAttempts) setAttempts(attemptResult);
      if (bundle.data) {
        setBal(bundle.data.balances);
        setPayments(bundle.data.payments);
        setTrip(bundle.data.trip);
      } else {
        setBal(null); setPayments(null); setTrip(null);
        setLoadError(bundle.error || 'Connect and refresh to review settlement.');
      }
    } catch (error: any) {
      if (generation === loadGeneration.current) {
        setReadAccountId(user.id);
        setRead(failedRead(error));
        setLoadError(error?.message || 'Connect and refresh to review settlement.');
        setBal(null); setPayments(null); setTrip(null);
      }
    }
  }, [id, user?.id]);
  useFinancialRefresh(user?.id, id, load);

  useFocusEffect(useCallback(() => {
    void load({ preferCache: sessionMode === 'offline' });
    return () => { loadGeneration.current += 1; };
  }, [load, sessionMode]));

  useFocusEffect(useCallback(() => {
    if (!user?.id || !id) return () => {};
    return syncCoordinator.subscribe((event) => {
      if (event.accountId === user.id && event.tripId === id) void load();
    });
  }, [user?.id, id, load]));

  const members = bal?.members ?? [];
  const displayNames = memberDisplayNames(members);
  const nameOf = (mid: string) => displayNames[mid] || 'Member not recorded';
  const currency = bal?.currency ?? '';
  const loading = !bal || !payments || !trip;
  const offlineView = sessionMode === 'offline' || read?.source === 'cache';
  const queuedCaptureAvailable = paymentCaptureActive() && paymentProtocolReady
    && !!read?.data && !read.cacheError && !pendingError;
  const reviewItem = reviewId ? pending.find((item) => item.clientMutationId === reviewId) : null;
  const reviewReady = !reviewId || (reviewItem?.state === 'needs_review'
    && reviewItem.lastSafeErrorCode !== 'client_mutation_conflict');

  const recommendations = bal?.transfers ?? [];
  const directDebts = bal?.settlement_projection?.settlement_mode === 'direct'
    || (!bal?.settlement_projection?.settlement_mode && trip?.simplify_debts === false);
  const history = [...(payments ?? [])].sort((a, b) =>
    (a.created_at || '') < (b.created_at || '') ? 1 : -1,
  );
  const guarded = guardedTrip(trip);
  const attemptHistory = (attempts ?? [])
    .filter(attempt => !attempt.settlement_intent_id
      && (!guarded || attempt.status === 'needs_review' || attempt.status === 'closed'))
    .sort((a, b) => (b.initiated_at || '').localeCompare(a.initiated_at || ''));
  const wholeUnit = true;

  const allow = (toId: string) => !!trip && !!reviewReady
    && (queuedCaptureAvailable || (!paymentCaptureActive() && !reviewId && !offlineView && !!attempts))
    && canRecordPayment(
    trip, toId, user?.id, members, user?.is_super_admin === true,
  );
  const canPayViaUpi = (fromId: string) => !offlineView && !!attempts && !!trip && canInitiateUpiPayment(
    trip, fromId, user?.id, members, user?.is_super_admin === true,
  );
  const canReviewUpi = (toId: string) => !offlineView && !!trip && trip.id === id && canReviewUpiAttempt(
    trip, toId, user?.id, trip.members, user?.is_super_admin === true,
  );

  // ---- Async mutations (only reached AFTER the ConfirmModal guard-rail) ----
  const doRecord = async (selected: Transfer, amount: number, note: string,
    preparedItem: PendingPayment | null, restoreEditor: () => void) => {
    if (!trip || !bal || !read || !user?.id) return;
    setBusy(true);
    try {
      if (preparedItem) {
        await capturePayment(preparedItem, reviewId);
        toast.show('Saved on this device. Pending sync.', 'success');
        if (reviewId) router.replace(`/trip/${id}/settle-up`);
        else await load();
      } else if (!paymentCaptureActive() && !offlineView && !reviewId && attempts) {
        await recordPayment(id, { from_member_id: selected.from_member_id,
          to_member_id: selected.to_member_id, amount, ...(note ? { note } : {}) });
        toast.show('Payment recorded', 'success');
        await load();
      } else {
        throw new Error('Connect and review this payment before recording it.');
      }
    } catch (e: any) {
      toast.show(e.message || 'Could not record payment', 'error');
      if (preparedItem) restoreEditor();
      else await load();
    } finally {
      setBusy(false);
    }
  };
  const doEdit = async (paymentId: string, amount: number, originalAmount: number, note?: string) => {
    if (offlineView || !attempts) return;
    setBusy(true);
    try {
      const body: { amount?: number; note: string } = { note: note ?? '' };
      // Omitting an unchanged amount lets a legacy decimal record receive a note-only edit after
      // whole-unit policy is enabled. Any actual amount edit must satisfy the new policy.
      if (amount !== originalAmount) body.amount = amount;
      await editPayment(id, paymentId, body);
      toast.show('Payment updated', 'success');
      await load();
    } catch (e: any) {
      toast.show(e.message || 'Could not update payment', 'error');
      await load(); // self-heal: a 409 (or any failure) refreshes balances so the user can retry
    } finally {
      setBusy(false);
    }
  };
  const doDelete = async (paymentId: string) => {
    if (offlineView || !attempts) return;
    setBusy(true);
    try {
      await deletePayment(id, paymentId);
      toast.show('Payment removed', 'success');
      await load();
    } catch (e: any) {
      toast.show(e.message || 'Could not remove payment', 'error');
    } finally {
      setBusy(false);
    }
  };

  const reviewAttempt = async (
    attempt: PaymentAttempt,
    update: PaymentAttemptRecipientUpdate,
  ) => {
    const { action } = update;
    if (!user?.id || busy || reviewRequest.current?.scope === reviewScope
      || attempt.settlement_intent_id || !canReviewUpi(attempt.to_member_id)
      || (guarded && action !== 'close_review' && action !== 'link_existing_payment')
      || (action === 'close_review' && !update.reason.trim())) return;

    const request = { scope: reviewScope };
    reviewRequest.current = request;
    setReviewingScope(reviewScope);
    const isCurrent = () => activeReviewScope.current === reviewScope && reviewRequest.current === request;
    try {
      const updated = await updatePaymentAttemptRecipient(id, attempt.id, update);
      if (!isCurrent()) return;
      setAttempts(previous => [updated, ...(previous ?? []).filter(row => row.id !== updated.id)]);
      if (action === 'close_review') setCloseDraft(null);
      if (updated.status !== 'needs_review') setReviewTarget(null);
      if (action === 'confirm_received' && updated.reason === 'no_current_payable') {
        toast.show('Checked again. There is no payable for this pair. Review the recorded payments.', 'info');
        setReviewTarget({ scope: reviewScope, attempt: updated });
      } else {
        toast.show({
          confirm_received: updated.status === 'settled_recipient_confirmed'
            ? 'UPI payment confirmed and recorded'
            : 'Payment moved to review',
          report_not_received: 'Payment marked for review',
          close_review: 'Payment review closed',
          link_existing_payment: 'Linked to the recorded payment',
        }[action], 'success');
      }
      if (guarded) {
        loadGeneration.current += 1;
        publishFinancialChange({ accountId: user.id, tripId: id, reason: 'mutation' });
      } else {
        void load({ refreshAttempts: false });
      }
    } catch (error: unknown) {
      if (!isCurrent()) return;
      const message = error instanceof Error ? error.message : 'Could not update the UPI payment';
      if (action === 'close_review') {
        setCloseDraft(draft => draft ? { ...draft, error: message } : draft);
      } else {
        toast.show(message, 'error');
        if (activeReview) setReviewTarget({ ...activeReview });
      }
      void load();
    } finally {
      if (reviewRequest.current === request) {
        reviewRequest.current = null;
        setReviewingScope(null);
      }
    }
  };

  // ---- Flows: editor -> guard-rail -> mutation ----
  const openRecord = (transfer: Transfer) => {
    if (guardedTrip(trip)) { router.push(`/trip/${id}/financial-review`); return; }
    setEditor({
      mode: 'record', fromId: transfer.from_member_id, toId: transfer.to_member_id,
      fromName: nameOf(transfer.from_member_id), toName: nameOf(transfer.to_member_id),
      initial: reviewItem ? Number(reviewItem.payload.amount) : transfer.amount,
      max: transfer.amount, note: reviewItem?.payload.note,
      transfer: { ...transfer }, fetchedAt: read?.fetchedAt ?? Date.now(),
    });
  };

  const openUpiHandoff = (transfer: Transfer) => {
    if (guardedTrip(trip)) { router.push(`/trip/${id}/financial-review`); return; }
    setHandoff({
    fromId: transfer.from_member_id,
    fromName: nameOf(transfer.from_member_id),
    toId: transfer.to_member_id,
    toName: nameOf(transfer.to_member_id),
    amount: transfer.amount,
    });
  };

  const resumeUpiAttempt = (attempt: PaymentAttempt) => {
    if (guardedTrip(trip)) { router.push(`/trip/${id}/financial-review`); return; }
    setHandoff({
    fromId: attempt.from_member_id,
    fromName: attempt.from_name_snapshot || nameOf(attempt.from_member_id),
    toId: attempt.to_member_id,
    toName: attempt.to_name_snapshot || nameOf(attempt.to_member_id),
    amount: Number(attempt.source_amount),
    attempt,
    });
  };

  const openEdit = (payment: Payment) => {
    if (guardedTrip(trip)) { router.push(`/trip/${id}/financial-review`); return; }
    setEditor({
      mode: 'edit', fromId: payment.from_member_id, toId: payment.to_member_id,
      fromName: nameOf(payment.from_member_id), toName: nameOf(payment.to_member_id),
      // Cap on edit = current residual + this payment's own effect (mirrors the backend).
      initial: payment.amount,
      max: currentSuggestedAmount(
        recommendations, payment.from_member_id, payment.to_member_id,
      ) + payment.amount,
      paymentId: payment.id,
      note: payment.note ?? '',
      originalAmount: payment.amount,
      amountLocked: payment.source === 'upi_recipient_confirmed',
    });
  };

  const onEditorSubmit = (amount: number, note: string) => {
    const e = editor;
    if (!e) return;
    const remark = note.trim();
    let preparedItem: PendingPayment | null = null;
    if (e.mode === 'record' && paymentCaptureActive() && !queuedCaptureAvailable) {
      toast.show('Payment sync needs a connection. Keep this form and reconnect to review the suggestion.', 'error');
      return;
    }
    if (e.mode === 'record' && queuedCaptureAvailable && e.transfer && trip && bal && user?.id) {
      try {
        preparedItem = makePaymentOutboxItem(user.id, trip, bal, e.transfer, amount, remark,
          e.fetchedAt ?? Date.now(), e.clientMutationId, e.queuedAt,
          user.is_super_admin === true);
      } catch (error: any) {
        toast.show(error?.message || 'This payment suggestion changed. Review it again.', 'error');
        return;
      }
    }
    setEditor(null);
    setConfirm({
      title: e.mode === 'edit'
        ? (e.amountLocked ? 'Update payment remark?' : 'Update payment?')
        : 'Confirm payment',
      message: e.amountLocked
        ? `Update the remark for ${e.fromName}’s recipient-confirmed UPI payment to ${e.toName}? The amount stays ${formatMoney(e.initial, { currency })}.`
        : preparedItem && e.mode === 'record'
          ? `Confirm ${e.fromName} already paid ${formatMoney(amount, { currency })} to ${e.toName}? This uses a last-confirmed suggestion and will stay pending until the server checks it. Confirmed balances stay unchanged until then.`
          : `Confirm ${e.fromName} paid ${formatMoney(amount, { currency })} to ${e.toName}?`,
      yesLabel: e.mode === 'edit' ? 'Update' : preparedItem ? 'Save pending record' : 'Confirm',
      yesVariant: 'primary',
      yesId: 'payment-confirm',
      onYes: () => {
        setConfirm(null);
        if (e.mode === 'edit' && e.paymentId) {
          doEdit(e.paymentId, amount, e.originalAmount ?? e.initial, remark);
        }
        else if (e.transfer) doRecord(e.transfer, amount, remark, preparedItem,
          () => setEditor({ ...e, initial: amount, note: remark,
            clientMutationId: preparedItem?.clientMutationId,
            queuedAt: preparedItem?.queuedAt }));
      },
    });
  };

  const askDelete = (payment: Payment) => {
    if (guardedTrip(trip)) { router.push(`/trip/${id}/financial-review`); return; }
    setConfirm({
      title: 'Remove this payment?',
      message: `This deletes "${nameOf(payment.from_member_id)} paid ${formatMoney(payment.amount, { currency })} to ${nameOf(payment.to_member_id)}" and re-opens that much of the balance.`,
      yesLabel: 'Remove',
      yesVariant: 'destructive',
      yesId: `payment-delete-${payment.id}`,
      onYes: () => { setConfirm(null); doDelete(payment.id); },
    });
  };

  // ---- Presentational pieces ----
  const Parties = ({ from, to, item }: { from: string; to: string; item?: PendingPayment }) => (
    <View style={styles.flex}>
      <View style={styles.partyRow}>
        <View style={[styles.dot, { backgroundColor: colors.danger + '22' }]}>
          <Icon name="arrow-up" size={14} color={colors.danger} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="caption" muted>Pays</T>
          <T variant="h4" color={colors.danger}>{item ? pendingMemberName(item, from, trip) : nameOf(from)}</T>
        </View>
      </View>
      <View style={[styles.connector, { borderColor: colors.border }]} />
      <View style={styles.partyRow}>
        <View style={[styles.dot, { backgroundColor: colors.success + '22' }]}>
          <Icon name="arrow-down" size={14} color={colors.success} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="caption" muted>Receives</T>
          <T variant="h4" color={colors.success}>{item ? pendingMemberName(item, to, trip) : nameOf(to)}</T>
        </View>
      </View>
    </View>
  );

  const Badge = ({ label, color, icon }: { label: string; color: string; icon?: 'check-circle' | 'clock' }) => (
    <View style={[styles.badge, { backgroundColor: color + '22' }]}>
      {icon ? <Icon name={icon} size={12} color={color} /> : null}
      <T variant="caption" color={color} style={{ fontWeight: '700', flexShrink: 1 }}>{label}</T>
    </View>
  );

  const attemptActivity = attemptHistory.length > 0 ? (
    <View style={styles.attemptSection} testID="upi-attempts-section">
      <T variant="h3">UPI payment activity</T>
      {attemptHistory.map((attempt) => {
        const sender = attempt.initiating_payer_user_id === user?.id;
        const reviewer = canReviewUpi(attempt.to_member_id);
        const link = attempt.review_link;
        const settled = attempt.status === 'settled_recipient_confirmed'
          || (!!link && attempt.review_link_state === 'current');
        const statusColor = settled
          ? colors.success
          : attempt.status === 'needs_review'
            ? colors.warning
            : attempt.status === 'canceled' || attempt.status === 'closed'
              || attempt.status === 'expired' || attempt.status === 'voided'
              ? colors.textMuted
              : colors.primary;
        return (
          <Card
            key={attempt.id}
            testID={`payment-attempt-${attempt.id}`}
            style={[
              styles.card,
              attempt.id === notificationPaymentAttemptId
                ? { borderColor: colors.primary, borderWidth: 2 }
                : undefined,
            ]}
          >
            <View style={styles.attemptHeader}>
              <View style={styles.flex}>
                <T variant="h4">
                  {attempt.from_name_snapshot || nameOf(attempt.from_member_id)} pays{' '}
                  {attempt.to_name_snapshot || nameOf(attempt.to_member_id)}
                </T>
                <T variant="caption" muted>{formatIST(attempt.updated_at)}</T>
              </View>
              <Badge
                label={link ? (settled ? 'Already recorded' : 'Linked payment needs review')
                  : attemptStatusLabel(attempt.status)}
                color={statusColor}
                icon={settled ? 'check-circle' : 'clock'}
              />
            </View>
            <View style={styles.attemptAmounts}>
              <View style={styles.flex}>
                <T variant="caption" muted>Reported outside Splitora</T>
                <T variant="h4">INR {attempt.inr_amount}</T>
              </View>
              {attempt.posted_amount != null ? (
                <View style={styles.flex}>
                  <T variant="caption" muted>Posted at confirmation</T>
                  <T variant="h4">
                    {formatMoney(attempt.posted_amount, {
                      currency: attempt.posted_currency || currency,
                    })}
                  </T>
                </View>
              ) : null}
            </View>
            {link ? (
              <View style={{ gap: SPACING.xs }}>
                <T muted>Recorded payment · {formatMoney(Number(link.payment.amount), { currency: link.payment.currency })}
                  {' · '}{formatIST(link.payment.created_at)}</T>
                {attempt.review_link_state === 'changed' && <T muted>The linked ledger entry was changed or removed. The original review is in the history.</T>}
                {attempt.review_link_state === 'unavailable' && <T muted>Refresh to check the linked ledger entry.</T>}
                {!guarded && settled && <Button label="View in payment history" variant="ghost" size="sm"
                  onPress={() => router.push(`/trip/${id}/settle-up?paymentId=${encodeURIComponent(link.payment.id)}`)} />}
              </View>
            ) : <T muted>{attemptExplanation(attempt, guarded)}</T>}
            {attempt.transaction_reference ? (
              <T variant="caption" muted testID={`payment-attempt-reference-${attempt.id}`}>
                Payer-entered reference: {attempt.transaction_reference} (not bank verified)
              </T>
            ) : null}
            {attempt.posted_amount != null
              && Number(attempt.source_amount) !== attempt.posted_amount ? (
                <T variant="caption" color={colors.warning} testID={`payment-attempt-capped-${attempt.id}`}>
                  The ledger amount was capped to the remaining payable; the original INR amount
                  and confirmation audit are unchanged.
                </T>
              ) : null}
            {attempt.status === 'initiated' && sender ? (
              <Button
                label="Resume payment"
                variant="secondary"
                size="sm"
                onPress={() => resumeUpiAttempt(attempt)}
                accessibilityLabel="Resume UPI payment and report paid or not paid"
                testID={`payment-attempt-resume-${attempt.id}`}
              />
            ) : null}
            {attempt.status === 'awaiting_confirmation' && reviewer ? (
              <View style={styles.attemptActions}>
                <Button
                  label="Confirm received"
                  size="sm"
                  loading={busy}
                  disabled={busy}
                  onPress={() => { void reviewAttempt(attempt, { action: 'confirm_received' }); }}
                  testID={`payment-attempt-confirm-${attempt.id}`}
                />
                <Button
                  label="Not received"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onPress={() => { void reviewAttempt(attempt, { action: 'report_not_received' }); }}
                  testID={`payment-attempt-not-received-${attempt.id}`}
                />
              </View>
            ) : null}
            {attempt.status === 'needs_review' && reviewer ? (
              <Button label="Review payment" size="sm" disabled={busy}
                onPress={() => setReviewTarget({ scope: reviewScope, attempt })}
                testID={`payment-attempt-review-${attempt.id}`} />
            ) : null}
          </Card>
        );
      })}
    </View>
  ) : null;

  const paymentReviewSheet = activeReview && !closeReview && canReviewUpi(activeReview.attempt.to_member_id) ? (
    <PaymentReviewSheet key={activeReview.attempt.id} attempt={activeReview.attempt}
      options={reviewDetails?.options ?? null} error={reviewDetails?.error ?? null}
      loading={!reviewDetails} busy={busy}
      onReload={() => setReviewTarget({ ...activeReview })}
      onUpdate={update => { void reviewAttempt(activeReview.attempt, update); }}
      onResolve={() => setCloseDraft({ ...activeReview, reason: '' })}
      onClose={() => setReviewTarget(null)}
      onFinancialReview={guarded ? () => { setReviewTarget(null); router.push(`/trip/${id}/financial-review`); } : undefined}
    />
  ) : null;

  const closeReviewDialog = closeReview ? (
    <ConfirmModal
      visible
      title="Close payment review"
      message={closeReview.error || 'Record how this payment report was resolved. Closing only updates the review history.'}
      onRequestClose={() => { if (!busy) setCloseDraft(null); }}
      testID="payment-attempt-close-dialog"
      textInput={{
        label: 'Reason (required)',
        value: closeReview.reason,
        editable: !busy,
        onChangeText: reason => setCloseDraft(draft => draft ? { ...draft, reason, error: undefined } : draft),
        testID: 'payment-attempt-close-reason',
      }}
      actions={[
        { label: 'Cancel', variant: 'cancel', disabled: busy, onPress: () => setCloseDraft(null) },
        {
          label: 'Close review',
          variant: 'primary',
          disabled: busy || !closeReview.reason.trim() || !canReviewUpi(closeReview.attempt.to_member_id),
          onPress: () => { void reviewAttempt(closeReview.attempt, { action: 'close_review', reason: closeReview.reason.trim() }); },
          testID: 'payment-attempt-close-submit',
        },
      ]}
    />
  ) : null;

  if (trip && user && guarded) return <Screen edges={['left', 'right', 'bottom']} onRefresh={() => void load()}>
    {read ? <OfflineReadStatus result={read} onRetry={load} /> : null}
    <ReviewedSettlementHub trip={{ ...trip, owner_id: trip.owner_id ?? '', admin_ids: trip.admin_ids ?? [] }} accountId={user.id} sessionMode={sessionMode} isAdmin={!!(user.is_super_admin || trip.owner_id === user.id || trip.admin_ids?.includes(user.id))}
      expenseNames={Object.fromEntries((read?.data?.expenses ?? []).map(value => { const expense = value as { id: string; description?: string; category?: string };
        return [expense.id, expense.description || expense.category || 'Expense']; }))}
      focusIntentId={params.intentId}
      focusAttemptId={attemptHistory.some(attempt => attempt.id === notificationPaymentAttemptId) ? undefined : notificationPaymentAttemptId}
      onChanged={load}
      onAdminReview={() => router.push(`/trip/${id}/financial-review`)} />
    <Button label="Financial review, corrections and offsets" variant="secondary" onPress={() => router.push(`/trip/${id}/financial-review`)} testID="open-financial-review" />
    {attemptActivity}
    {pending.length > 0 && <><T>Existing offline payment drafts need explicit online financial review. They do not confirm receipt or expense coverage.</T>
      {pending.map(item => <Button key={item.clientMutationId} label="Review existing payment draft" variant="secondary"
        onPress={() => router.push(`/trip/${id}/pending-payment?mutationId=${encodeURIComponent(item.clientMutationId)}`)} />)}</>}
    {closeReviewDialog}
    {paymentReviewSheet}
  </Screen>;

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {read ? <OfflineReadStatus result={read} onRetry={load} /> : null}
      {!loading && bal ? (
        <Card variant="muted" testID="settlement-mode" style={{ marginBottom: SPACING.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
            <Icon name="arrow-left-right" size={18} color={colors.primary} />
            <View style={{ flex: 1, minWidth: 0, gap: SPACING.xs }}>
              <T variant="label">{directDebts ? 'Direct repayment plan' : 'Simplified debts'}</T>
              <T variant="caption" muted>
                {directDebts
                  ? 'Repay expense payers directly. Earlier unpaid settlement pairs may carry forward.'
                  : 'Balances are combined to reduce the number of repayments.'}
              </T>
            </View>
          </View>
        </Card>
      ) : null}
      {reviewId ? <T variant="caption" color={colors.warning} testID="payment-review-banner">
        {reviewReady
          ? 'Choose the suggested pair and confirm the amount and receiver to replace the pending record. Nothing changes automatically.'
          : 'This pending payment is no longer available for editing. Open its review to check the latest state.'}
      </T> : null}
      {pendingError ? <T variant="caption" color={colors.warning} testID="payment-pending-error">
        Pending payment records could not be read on this device.
      </T> : null}
      {loadError ? (
        <EmptyState
          icon="alert"
          title={readFailureTitle(read)}
          body={loadError}
          ctaLabel="Try again"
          onCta={load}
          testID="settle-error"
        />
      ) : loading ? (
        <SkeletonCard count={3} />
      ) : recommendations.length === 0 ? (
        <EmptyState
          icon="check-circle"
          title="All square!"
          body="No one owes anything in this group."
          testID="settle-empty"
        />
      ) : (
        recommendations.map((transfer, index) => {
          const activeAttempt = activePaymentAttemptForDirection(
            attempts, transfer.from_member_id, transfer.to_member_id,
          );
          return (
          <Card key={`${transfer.from_member_id}-${transfer.to_member_id}-${index}`} style={styles.card}>
            <View style={styles.cardTop}>
              <Parties from={transfer.from_member_id} to={transfer.to_member_id} />
              <View style={styles.amountColumn}>
                <AmountText
                  value={transfer.amount}
                  currency={currency}
                  whole={wholeUnit}
                  variant="money"
                  testID={`payable-${index}`}
                />
              </View>
            </View>
            <View style={styles.recommendationActions}>
              {canPayViaUpi(transfer.from_member_id) ? (
                <Button
                  label={activeAttempt ? 'UPI pending' : 'Pay via UPI'}
                  size="sm"
                  icon="wallet"
                  onPress={() => openUpiHandoff(transfer)}
                  disabled={!!activeAttempt}
                  accessibilityLabel={activeAttempt
                    ? 'UPI payment already pending for this payer and recipient'
                    : 'Pay via UPI'}
                  testID={`upi-pay-${index}`}
                />
              ) : null}
              {allow(transfer.to_member_id) ? (
                <Button
                  label="Record payment"
                  variant={canPayViaUpi(transfer.from_member_id) ? 'secondary' : 'primary'}
                  size="sm"
                  loading={busy}
                  onPress={() => openRecord(transfer)}
                  testID={`record-payment-${index}`}
                />
              ) : null}
            </View>
          </Card>
          );
        })
      )}

      {attemptActivity}

      {pending.length > 0 || history.length > 0 ? (
        <View style={styles.historySection}>
          <T variant="h3">Payments</T>
          {pending.map((item) => (
            <Card key={item.clientMutationId}
              testID={`payment-pending-${item.clientMutationId}`}
              accessibilityLabel={`${pendingDisplay(item, trip).identity}, ${pendingDisplay(item, trip).amount}, ${pendingStatusLabel(item)}`} style={styles.card}>
              <View style={styles.cardTop}>
                <Parties from={item.payload.from_member_id} to={item.payload.to_member_id} item={item} />
                <View style={styles.amountColumn}>
                  <T variant="h4" style={{ textAlign: 'right' }}>{formatMoney(item.payload.amount, { currency: item.payload.expected_currency })}</T>
                </View>
              </View>
              <View style={styles.pendingActions}>
                <Badge
                  label={item.state === 'needs_review' ? 'Needs review'
                    : item.state === 'sending' ? 'Syncing'
                      : item.state === 'awaiting_reconcile' ? 'Confirming'
                        : item.state === 'paused_auth' ? 'Sign in to sync' : 'Pending sync'}
                  color={colors.warning} icon="clock"
                />
                <Button label="Review" fullWidth accessibilityLabel={pendingDisplay(item, trip).actionLabel('Review')} size="sm" variant="secondary"
                  onPress={() => router.push(`/trip/${id}/pending-payment?mutationId=${encodeURIComponent(item.clientMutationId)}`)}
                  testID={`payment-review-${item.clientMutationId}`} />
              </View>
            </Card>
          ))}
          {history.map((payment) => (
            <Card
              key={payment.id}
              testID={`payment-history-${payment.id}`}
              style={[
                styles.card,
                payment.id === notificationPaymentId
                  ? { borderColor: colors.primary, borderWidth: 2 }
                  : undefined,
              ]}
            >
              <View style={styles.cardTop}>
                <Parties from={payment.from_member_id} to={payment.to_member_id} />
                <View style={styles.amountColumn}>
                  <T variant="caption" muted style={{ textAlign: 'right' }}>{formatMoney(payment.amount, { currency })}</T>
                  <Badge
                    label={payment.source === 'upi_recipient_confirmed'
                      ? 'UPI — recipient confirmed'
                      : 'Paid'}
                    color={colors.success}
                    icon="check-circle"
                  />
                </View>
              </View>
              <View style={[styles.log, { borderTopColor: colors.border }]}>
                <View style={styles.logRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T variant="caption" muted>{formatIST(payment.created_at)}</T>
                    {payment.note?.trim() ? (
                      <T variant="caption" muted numberOfLines={2}>{payment.note.trim()}</T>
                    ) : null}
                  </View>
                  {allow(payment.to_member_id) ? (
                    <View style={styles.logActions}>
                      <IconButton
                        name="pencil" size={16} variant="plain" accessibilityLabel="Edit payment"
                        onPress={() => openEdit(payment)} testID={`payment-edit-${payment.id}`}
                      />
                      <IconButton
                        name="trash" size={16} color={colors.danger} accessibilityLabel="Delete payment"
                        onPress={() => askDelete(payment)} testID={`payment-delete-btn-${payment.id}`}
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {editor && readAccountId === user?.id ? (
        <AmountModal
          title={editor.mode === 'edit'
            ? (editor.amountLocked ? 'Edit payment remark' : 'Edit payment')
            : 'Record payment'}
          subtitle={`${editor.fromName} pays ${editor.toName}`}
          initial={editor.initial}
          max={editor.max}
          currency={currency}
          amountLocked={editor.amountLocked}
          initialNote={editor.note ?? ''}
          submitLabel={editor.mode === 'edit' ? 'Continue' : 'Continue'}
          onCancel={() => setEditor(null)}
          onSubmit={onEditorSubmit}
        />
      ) : null}

      {handoff && trip && readAccountId === user?.id ? (
        <UpiPaymentSheet
          visible
          tripId={id}
          tripName={trip.name}
          fromMemberId={handoff.fromId}
          fromName={handoff.fromName}
          toMemberId={handoff.toId}
          toName={handoff.toName}
          initialAmount={handoff.amount}
          currency={currency}
          wholeUnit={wholeUnit}
          initialAttempt={handoff.attempt ?? null}
          onAttemptChanged={async () => { await load(); }}
          onClose={() => {
            setHandoff(null);
            void load();
          }}
        />
      ) : null}

      <ConfirmModal
        visible={!!confirm && readAccountId === user?.id}
        title={confirm?.title || ''}
        message={confirm?.message}
        onRequestClose={() => setConfirm(null)}
        actions={[
          { label: 'Cancel', variant: 'cancel', onPress: () => setConfirm(null) },
          {
            label: confirm?.yesLabel || 'Confirm',
            variant: confirm?.yesVariant || 'primary',
            onPress: () => confirm?.onYes(),
            testID: confirm?.yesId,
          },
        ]}
      />
      {closeReviewDialog}
      {paymentReviewSheet}
    </Screen>
  );
}

// Themed amount-entry modal (mirrors ConfirmModal's look). Prefilled to the full payable with a
// "Max <amt>" hint and >0 / <=max validation; a valid submit hands the amount back so the caller can
// raise the ConfirmModal guard-rail.
// Exported (named) for a focused render test of the ✕/footer wiring — expo-router only consumes
// the file's default export, so this does not register a route.
export function AmountModal({
  title, subtitle, initial, max, currency, initialNote, submitLabel,
  amountLocked = false, onCancel, onSubmit,
}: {
  title: string; subtitle: string; initial: number; max: number; currency: string;
  initialNote: string; submitLabel: string;
  /** Deprecated compatibility props; whole-unit input is now application-wide. */
  wholeUnit?: boolean; allowLegacyDecimal?: boolean;
  amountLocked?: boolean;
  onCancel: () => void;
  onSubmit: (amount: number, note: string) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [amountStr, setAmountStr] = useState(String(initial));
  const [noteStr, setNoteStr] = useState(initialNote);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<TextInput>(null);

  const submit = () => {
    if (amountLocked) {
      onSubmit(initial, noteStr);
      return;
    }
    const parsed = Number(amountStr);
    const amt = parsed;
    const v = validatePaymentAmount(amt, max, {
      wholeUnit: true,
      currency,
      rawAmount: amountStr,
    });
    if (!v.ok) {
      const message = v.error || 'Enter a valid amount';
      setError(message);
      requestAnimationFrame(() => {
        amountRef.current?.focus();
        AccessibilityInfo.announceForAccessibility(message);
      });
      return;
    }
    onSubmit(amt, noteStr);
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onCancel}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {/* Tap-outside-to-dismiss (kept). The KeyboardAvoidingView lifts the centered card above the
          keyboard so the pinned Cancel/Continue footer stays reachable; the body scrolls if it can't
          fit (small screens / keyboard open). */}
      <Pressable style={styles.scrim} onPress={onCancel}>
        <KeyboardAvoidingView
          behavior="padding"
          automaticOffset
          testID="payment-keyboard-view"
          style={[
            styles.modalKav,
            {
              paddingTop: insets.top + SPACING.lg,
              paddingBottom: insets.bottom + SPACING.lg,
              paddingLeft: insets.left + SPACING.lg,
              paddingRight: insets.right + SPACING.lg,
            },
          ]}
        >
          <Pressable
            onPress={() => {}}
            style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            {/* Header: title + explicit ✕ close (cancels WITHOUT recording). Reuses the canonical
                IconButton close pattern from src/ui/Toast.tsx (44px hit target, themed muted). */}
            <View style={styles.modalHeader}>
              <T variant="h3" style={{ flex: 1 }}>{title}</T>
              <IconButton
                name="close"
                onPress={onCancel}
                accessibilityLabel="Close"
                variant="plain"
                size={18}
                color={colors.textMuted}
                testID="payment-close"
                style={styles.modalClose}
              />
            </View>
            <ScrollView
              style={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: SPACING.xs }}
            >
              <T muted>{subtitle}</T>
              {amountLocked ? (
                <Card variant="muted" style={styles.lockedAmount} testID="payment-locked-amount">
                  <T variant="label" muted>Recipient-confirmed amount</T>
                  <AmountText value={initial} currency={currency} variant="money" />
                  <T variant="caption" muted>
                    This confirmed amount is part of the UPI audit and cannot be changed.
                  </T>
                </Card>
              ) : (
                <Input
                  ref={amountRef}
                  label={`Amount (${currency})`}
                  value={amountStr}
                  onChangeText={(t) => { setAmountStr(t); if (error) setError(null); }}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  placeholder={currencyAmountPlaceholder(currency)}
                  helper={`Whole ${currency} amounts only · Max ${formatMoney(max, { currency })}`}
                  error={error}
                  autoFocus
                  returnKeyType="next"
                  containerStyle={{ marginTop: SPACING.md }}
                  testID="payment-amount-input"
                />
              )}
              <Input
                label="Remark (optional)"
                value={noteStr}
                onChangeText={setNoteStr}
                placeholder="Made the payment on Gpay app."
                multiline
                autoFocus={amountLocked}
                submitBehavior="newline"
                containerStyle={{ marginTop: SPACING.md }}
                testID="payment-remark-input"
              />
            </ScrollView>
            {/* Footer pinned below the scroll region — always visible/reachable. */}
            <View style={styles.modalFooter}>
              <View style={styles.modalAction}>
                <Button label="Cancel" variant="secondary" onPress={onCancel} fullWidth />
              </View>
              <View style={styles.modalAction}>
                <Button
                  label={submitLabel}
                  onPress={submit}
                  fullWidth
                  testID={amountLocked ? 'payment-remark-continue' : 'payment-amount-continue'}
                />
              </View>
            </View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { gap: SPACING.sm },
  cardTop: { flexDirection: 'row', gap: SPACING.md, alignItems: 'center' },
  amountColumn: { alignItems: 'flex-end', gap: SPACING.sm, maxWidth: '50%', minWidth: 0, flexShrink: 1 },
  partyRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  connector: { height: 12, marginLeft: 13, borderLeftWidth: 2, marginVertical: 2 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%', flexShrink: 1,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.pill,
  },
  pendingActions: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between',
    alignItems: 'center', gap: SPACING.sm,
  },
  log: { marginTop: SPACING.sm, paddingTop: SPACING.sm, borderTopWidth: StyleSheet.hairlineWidth, gap: SPACING.xs },
  logRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  logActions: { flexDirection: 'row', alignItems: 'center' },
  recommendationActions: { alignItems: 'stretch', width: '100%', gap: SPACING.sm },
  attemptSection: { marginTop: SPACING.lg, gap: SPACING.sm },
  attemptHeader: {
    flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm,
  },
  attemptAmounts: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: SPACING.md,
  },
  attemptActions: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm,
  },
  detailsCard: { gap: SPACING.sm, marginTop: SPACING.lg },
  detailRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
  detailValues: { gap: 2 },
  historySection: { marginTop: SPACING.lg, gap: SPACING.sm },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  // KAV owns the centering + outer padding so `behavior:'padding'` can add keyboard-height inset
  // and slide the card up on iOS.
  modalKav: { flex: 1, justifyContent: 'center' },
  // maxHeight bounds the card so the body ScrollView can scroll; header + footer stay pinned.
  modalCard: { borderRadius: RADIUS.lg, borderWidth: 1, padding: SPACING.lg, maxHeight: '90%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.xs },
  modalFooter: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  modalAction: { flex: 1 },
  // flexShrink lets the scroll area absorb overflow (keyboard open / small screen) while the
  // header and footer keep their natural height.
  modalBody: { flexGrow: 0, flexShrink: 1 },
  lockedAmount: { gap: SPACING.xs, marginTop: SPACING.md },
  // Negative margins overlap the card padding so the 44px ✕ hit target aligns to the top-right
  // edge without growing the header (mirrors src/ui/Toast.tsx `close`).
  modalClose: { marginVertical: -SPACING.sm, marginRight: -SPACING.sm },
});
