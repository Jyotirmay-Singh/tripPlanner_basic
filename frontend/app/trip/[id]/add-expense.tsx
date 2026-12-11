import { isCategoryName } from '../../../src/categories';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, TouchableOpacity, StyleSheet,
  Image, Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useNetInfo } from '@react-native-community/netinfo';
import { api, ApiError, uploadReceipt, type ExchangeRateQuote } from '../../../src/api';
import { failedRead, loadTripReadBundle, readFailureTitle, type CompleteTrip, type ReadResult } from '../../../src/offlineReads';
import { offlineStore } from '../../../src/offlineStore';
import { captureExpense, expenseCaptureActive, makeExpenseOutboxItem, makeRetryableExpensePayload,
  type ExpenseCreatePayload, type PendingExpense } from '../../../src/offlineExpenses';
import OfflineReadStatus from '../../../src/OfflineReadStatus';
import { useAuth } from '../../../src/AuthContext';
import { useTheme } from '../../../src/ThemeContext';
import { SPACING, RADIUS, FONTS, CONTENT_MAX_WIDTH } from '../../../src/theme';
import T from '../../../src/T';
import ExpenseNoteField from '../../../src/ExpenseNoteField';
import { EXPENSE_NOTE_LIMIT, expenseNoteLength, normalizeExpenseNote } from '../../../src/expenseNote';
import SplitModeSelector, { SplitMode, splitPreviewLabel } from '../../../src/SplitModeSelector';
import ExactSplitEditor from '../../../src/ExactSplitEditor';
import { ExactRow, buildExactRows, reconcile, resolveEntityShares, rowsToCustomAmounts } from '../../../src/exactSplit';
import { memberDisplayNames, familyMemberDisplayNames } from '../../../src/displayNames';
import { buildFamilyParticipants, familyMemberAllocations, familyMemberIds } from '../../../src/familyParticipation';
import { formatBudgetWarning, formatMoney } from '../../../src/format';
import { parseAmount, isValidAmount, refundExceedsSpend, REFUND_WARNING } from '../../../src/signedAmount';
import { createExpenseAmountFields } from '../../../src/expenseConversionPayload';
import {
  currencyAmountPlaceholder,
  currencyPrecisionIssue,
} from '../../../src/currencies';
import ReceiptViewer from '../../../src/ReceiptViewer';
import ConfirmModal from '../../../src/ConfirmModal';
import { formatDDMMYYYY, partsFromLocalDate, ddmmyyyyToDDMMYY, ddmmyyToDDMMYYYY, toISO } from '../../../src/date';
import {
  FormScreen, Screen, Card, Button, Input, CategoryPicker, Icon, SkeletonCard, EmptyState, useToast,
  CurrencyPicker, DateField, TimeField, ExchangeRatePanel,
} from '../../../src/ui';
import type { ApprovedConversion } from '../../../src/ui';

type Member = { id: string; name: string; kind: string; family_members: string[]; family_member_ids?: string[] };
type Trip = { id: string; name: string; currency: string; members: Member[] };
type ReceiptAsset = { uri: string; mimeType?: string; fileName?: string };
type OnlineForeignSave = {
  scope: string;
  body: ReturnType<typeof makeRetryableExpensePayload>;
  receipt: ReceiptAsset | null;
  force: boolean;
};
type ExpenseCreateResponse = Parameters<typeof formatBudgetWarning>[0] & {
  requires_confirmation?: boolean;
  expense?: { id?: string };
};

export default function AddExpense() {
  const { id, reviewId } = useLocalSearchParams<{ id: string; reviewId?: string }>();
  const { colors } = useTheme();
  const {
    user, sessionMode,
    multiCurrencyCapability,
    multiCurrencyExpensesEnabled,
    refreshRuntimeConfig,
  } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [storedTrip, setTrip] = useState<Trip | null>(null);
  const [storedRead, setRead] = useState<ReadResult<CompleteTrip<Trip, { amount: number }, unknown, unknown, unknown>> | null>(null);
  const [readAccountId, setReadAccountId] = useState<string | null>(null);
  const formScope = useRef<string | null>(null);
  const scope = user?.id && id ? `${user.id}:${id}:${reviewId || ''}` : null;
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const [readAttempt, setReadAttempt] = useState(0);
  const retryRead = useCallback(() => { setReadAttempt(attempt => attempt + 1); }, []);
  const trip = readAccountId === user?.id ? storedTrip : null;
  const read = readAccountId === user?.id ? storedRead : null;
  const [expenseCurrency, setExpenseCurrency] = useState('INR');
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  // Net of every existing transaction's signed amount — drives the soft "refund > spend" warning only.
  const [tripNetSpend, setTripNetSpend] = useState(0);
  const [desc, setDesc] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [cat, setCat] = useState<string>('Food');
  // Date is held in display form (dd/mm/yyyy) for the calendar picker; converted to the stored
  // DD-MM-YY format only at submit. Time is optional ('HH:MM' or '' = none), empty by default.
  const [dateDisplay, setDateDisplay] = useState(formatDDMMYYYY(partsFromLocalDate(new Date())));
  const [dateError, setDateError] = useState<string | null>(null);
  const [time, setTime] = useState('');
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [splitSel, setSplitSel] = useState<string[]>([]);
  const [splitMode, setSplitMode] = useState<SplitMode>('PER_CAPITA');
  // Per-family headcount overrides are no longer settable from the UI (the count picker is gone);
  // a new expense always uses each family's full registered size. Kept as a stable empty map so the
  // shared preview helpers (familyShareEach / splitPreviewLabel) keep their signatures.
  const weightOverrides: Record<string, number> = {};
  // famId -> excluded member ids (default empty = everyone in the family participates).
  const [familyExcluded, setFamilyExcluded] = useState<Record<string, string[]>>({});
  // Phase 22 — EXACT: person-level rows (seeded once from the roster; the editor owns display state).
  const [exactRows, setExactRows] = useState<ExactRow[]>([]);
  const [receiptAsset, setReceiptAsset] = useState<ReceiptAsset | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const draftRef = useRef<string | null>(null);
  const [reviewItem, setReviewItem] = useState<PendingExpense | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [receiptWarn, setReceiptWarn] = useState(false);
  const [budgetWarn, setBudgetWarn] = useState<string | null>(null);
  const onlineBudgetSave = useRef<OnlineForeignSave | null>(null);
  const [onlineRetry, setOnlineRetry] = useState<OnlineForeignSave | null>(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [approvedConversion, setApprovedConversion] = useState<ApprovedConversion | null>(null);
  const [previewCanonicalAmount, setPreviewCanonicalAmount] = useState<number | null>(null);
  const handleApprovalChange = useCallback((value: ApprovedConversion | null) => {
    setApprovedConversion(value);
  }, []);
  const handleQuoteChange = useCallback((quote: ExchangeRateQuote | null) => {
    setPreviewCanonicalAmount(quote ? Number(quote.target_amount) : null);
  }, []);

  const captureEnabled = expenseCaptureActive();
  const network = useNetInfo();
  const networkOffline = captureEnabled && (network.isConnected === false || network.isInternetReachable === false);
  const wasNetworkOffline = useRef(networkOffline);
  useEffect(() => {
    if (wasNetworkOffline.current && !networkOffline) retryRead();
    wasNetworkOffline.current = networkOffline;
  }, [networkOffline, retryRead]);

  useEffect(() => {
    if (!networkOffline) void refreshRuntimeConfig().catch(() => {});
  }, [refreshRuntimeConfig, sessionMode, readAttempt, networkOffline]);

  useEffect(() => {
    if (!user?.id || !scope) return;
    let active = true;
    const newScope = formScope.current !== scope;
    if (newScope) {
      formScope.current = scope;
      setTrip(null);
      setAmount(''); setDesc(''); setNoteDraft(''); setReceiptAsset(null);
      setPaidBy(null); setSplitSel([]); setExactRows([]);
      setReviewItem(null); setReviewError(null); draftRef.current = null;
      onlineBudgetSave.current = null; setBudgetWarn(null); setOnlineRetry(null);
    }
    void loadTripReadBundle<Trip, { amount: number }, unknown, unknown, unknown>(
      user.id, id, sessionMode === 'offline' && readAttempt === 0,
    )
      .then(async (result) => {
        if (!active) return;
        setReadAccountId(user.id);
        setRead(result);
        if (!result.data) {
          if (newScope || result.authoritativeError) {
            formScope.current = null;
            setTrip(null);
          }
          return;
        }
        const t = result.data.trip;
        setTrip(t);
        if (newScope) setExpenseCurrency(t.currency || 'INR');
        setPaidBy((current) => newScope ? t.members[0]?.id ?? null : current ?? t.members[0]?.id ?? null);
        setSplitSel((current) => newScope || !current.length ? t.members.map((m) => m.id) : current);
        setExactRows((current) => newScope || !current.length ? buildExactRows(t.members) : current);
        setTripNetSpend(result.data.expenses.reduce((sum, expense) => sum + expense.amount, 0));
        if (reviewId && newScope) {
          try {
            const row = (await offlineStore.listOutbox(user.id)).find((item) =>
              item.clientMutationId === reviewId && item.tripId === id
              && item.operation === 'expense_create' && item.state === 'needs_review') as PendingExpense | undefined;
            if (!active) return;
            if (!row) { setReviewError('This pending expense is no longer ready for review.'); return; }
            setReviewItem(row);
            const payload = row.payload;
            setExpenseCurrency(String(payload.currency ?? payload.original_currency ?? t.currency));
            setAmount(String(payload.amount ?? payload.original_amount ?? ''));
            setDesc(String(payload.description ?? ''));
            setNoteDraft(typeof payload.note === 'string' ? payload.note : '');
            setCat(String(payload.category ?? 'Food'));
            setDateDisplay(ddmmyyToDDMMYYYY(String(payload.date ?? '')));
            setTime(String(payload.time ?? ''));
            setPaidBy(payload.paid_by_member_id);
            setSplitMode(payload.split_mode);
            const expected = payload.expected_roster;
            const currentIds = new Set(t.members.map((member) => member.id));
            const rosterMatches = Array.isArray(payload.split_member_ids)
              && payload.split_member_ids.every((memberId) => currentIds.has(memberId))
              && currentIds.has(payload.paid_by_member_id)
              && !!expected && typeof expected === 'object'
              && JSON.stringify((expected as { members?: unknown }).members) === JSON.stringify(
                [...new Set([...payload.split_member_ids, payload.paid_by_member_id])]
                  .sort().map((memberId) => {
                    const member = t.members.find((candidate) => candidate.id === memberId)!;
                    return { id: memberId, kind: member.kind,
                      family_member_ids: member.kind === 'family' ? familyMemberIds(member) : [] };
                  }),
              );
            if (!rosterMatches) {
              setReviewError('Group participants changed. Choose the payer and split again before saving.');
              setSplitSel([]);
              setExactRows(buildExactRows(t.members));
              setFamilyExcluded({});
            } else {
              setSplitSel(payload.split_member_ids);
              const custom = payload.custom_amounts ?? payload.original_custom_amounts;
              setExactRows(buildExactRows(t.members,
                custom && typeof custom === 'object' ? custom as Record<string, number> : null));
              const participants = payload.family_participants as Record<string, string[]> | null;
              setFamilyExcluded(Object.fromEntries(t.members.filter((member) => member.kind === 'family')
                .map((member) => [member.id, familyMemberIds(member).filter((personId) =>
                  participants?.[member.id] && !participants[member.id].includes(personId))])));
            }
          } catch {
            if (active) setReviewError('Pending expense could not be read on this device.');
          }
        }
      })
      .catch((error: unknown) => {
        if (active) {
          if (newScope) formScope.current = null;
          setReadAccountId(user.id);
          setRead(failedRead(error));
        }
      });
    return () => { active = false; };
  }, [id, reviewId, user?.id, scope, sessionMode, readAttempt]);

  const offlineView = sessionMode === 'offline' || read?.source === 'cache';
  const isForeign = !!trip && expenseCurrency !== trip.currency;
  const foreignOffline = networkOffline || sessionMode === 'offline' || read?.failure === 'offline'
    || (read?.source === 'cache' && !read.failure);
  const liveForeignCreate = isForeign && !reviewId && !foreignOffline && read?.source === 'live';
  const localCapture = captureEnabled && (!isForeign || !!reviewId || foreignOffline);
  const showExchangeRate = !localCapture && (!isForeign || (liveForeignCreate && multiCurrencyExpensesEnabled));
  const saveNeedsLiveRead = !localCapture && (offlineView || (isForeign && !liveForeignCreate));
  const currencyBlocked = isForeign && !localCapture && multiCurrencyCapability !== 'enabled';
  const conversionPending = isForeign && !localCapture && !approvedConversion;
  useEffect(() => {
    if (showExchangeRate) return;
    setApprovedConversion(null);
    setPreviewCanonicalAmount(null);
  }, [showExchangeRate]);

  const applyAsset = (r: ImagePicker.ImagePickerResult) => {
    if (!r.canceled && r.assets[0]?.uri) {
      const a = r.assets[0];
      setReceiptAsset({ uri: a.uri, mimeType: a.mimeType || 'image/jpeg', fileName: a.fileName ?? undefined });
    }
  };

  const pickFromLibrary = async () => {
    if (offlineView || localCapture) return;
    if (Platform.OS === 'ios') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return toast.show('Allow photo access to attach a receipt.', 'error');
    }
    applyAsset(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.4, allowsEditing: true }));
  };

  const note = normalizeExpenseNote(noteDraft);
  const noteTooLong = expenseNoteLength(note) > EXPENSE_NOTE_LIMIT;

  const finishOnlineSave = async (expenseId: string | undefined, receipt: ReceiptAsset | null) => {
    if (receipt && expenseId) {
      try {
        await uploadReceipt(id, expenseId, receipt);
      } catch (error) {
        toast.show(error instanceof Error ? error.message : 'Saved, but the receipt upload failed.', 'error');
      }
    }
    router.back();
  };

  const sendOnlineForeignSave = async (request: OnlineForeignSave) => {
    const qs = request.force ? '?force=true' : '';
    let expenseId: string;
    try {
      const result = await api<ExpenseCreateResponse>(`/trips/${id}/expenses${qs}`, {
        method: 'POST', body: request.body, timeoutMs: 12_000,
      });
      if (activeScope.current !== request.scope) return;
      if (result.requires_confirmation) {
        setOnlineRetry(null);
        onlineBudgetSave.current = { ...request, force: true };
        setBudgetWarn(formatBudgetWarning(result));
        return;
      }
      if (typeof result.expense?.id !== 'string' || !result.expense.id) throw new Error('Missing expense ID');
      expenseId = result.expense.id;
    } catch (error) {
      if (activeScope.current !== request.scope) return;
      const status = error instanceof ApiError ? error.status ?? 0 : 0;
      const outcomeUnknown = !(error instanceof ApiError)
        || error.code === 'network' || error.code === 'timeout' || error.code === 'aborted'
        || status === 408 || status === 429 || (status >= 500 && error.detailCode !== 'expense_retry_unavailable');
      setOnlineRetry(outcomeUnknown ? request : null);
      if (outcomeUnknown) {
        toast.show('Could not confirm the save. Retry when connected.', 'error');
      } else if (error instanceof ApiError) {
        if (error.detailCode === 'conversion_confirmation_required') {
          setApprovedConversion(null);
          setQuoteAttempt((attempt) => attempt + 1);
        }
        toast.show(error.detailCode === 'expense_retry_unavailable'
          ? 'The server cannot confirm retry-safe saves right now. Try again shortly.' : error.message, 'error');
      }
      return;
    }
    setOnlineRetry(null);
    toast.show('Transaction saved', 'success');
    await finishOnlineSave(expenseId, request.receipt);
  };

  const retryOnlineForeignSave = async (request: OnlineForeignSave) => {
    if (savingRef.current || scope !== request.scope) return;
    if (foreignOffline || read?.source !== 'live') {
      setOnlineRetry(request);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await sendOnlineForeignSave(request);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const submit = async (force = false, withoutReceipt = false) => {
    if (!isCategoryName(cat)) { toast.show('Choose an approved category before saving.', 'error'); return; }
    if (savingRef.current || noteTooLong) return;
    if (saveNeedsLiveRead) return toast.show('Connect to save this transaction.', 'error');
    if (!scope || !trip || !paidBy) return;
    if (reviewId && !reviewItem) return toast.show('This pending expense could not be found.', 'error');
    if (reviewId && !localCapture) return toast.show('Connect to review this pending expense.', 'error');
    if (localCapture && receiptAsset && !withoutReceipt) { setReceiptWarn(true); return; }
    if (isForeign && !localCapture && multiCurrencyCapability !== 'enabled') {
      const message = multiCurrencyCapability === 'disabled'
        ? 'Foreign-currency expenses are disabled by the server rollout setting.'
        : 'Could not verify currency conversion. Check your connection and try again.';
      return toast.show(message, 'error');
    }
    const precisionIssue = currencyPrecisionIssue(amount, expenseCurrency);
    if (precisionIssue) {
      setAmountError(precisionIssue);
      return toast.show(precisionIssue, 'error');
    }
    const a = parseAmount(amount);
    if (!isValidAmount(a)) {
      setAmountError('Enter a non-zero amount');
      return toast.show('Enter a non-zero amount', 'error');
    }
    setAmountError(null);
    const date = ddmmyyyyToDDMMYY(dateDisplay);  // -> stored DD-MM-YY (format unchanged)
    if (!date) {
      setDateError('Enter a valid date as dd/mm/yyyy');
      return toast.show('Enter a valid date as dd/mm/yyyy', 'error');
    }
    setDateError(null);
    if (isForeign && !localCapture && !approvedConversion) {
      return toast.show('Review and approve the conversion before saving.', 'error');
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const originalCurrencyFields = multiCurrencyExpensesEnabled || (localCapture && isForeign);
      const retryableOnline = captureEnabled && liveForeignCreate;
      const explicitSplit = localCapture || retryableOnline;
      const amountFields = createExpenseAmountFields({
        multiCurrencyEnabled: originalCurrencyFields,
        originalAmount: a,
        sourceCurrency: expenseCurrency,
        tripCurrency: trip.currency,
        approvedConversion: localCapture ? null : approvedConversion?.request,
      });
      let body: ExpenseCreatePayload;
      if (splitMode === 'EXACT') {
        // Phase 22 hard rule (mirror of the backend 422): amounts must add up to the total.
        if (!reconcile(exactRows, a, expenseCurrency).isValid) {
          setSaving(false);
          return toast.show('Assigned amounts must add up to the total.', 'error');
        }
        const shares = resolveEntityShares(exactRows, expenseCurrency);
        const selectedExact = [...new Set(exactRows.filter((row) => row.included && row.amount != null)
          .map((row) => row.entityId))];
        body = {
          ...amountFields, category: cat, description: desc, date, time: time || null,
          paid_by_member_id: paidBy,
          split_member_ids: explicitSplit ? selectedExact : Object.keys(shares),
          split_mode: 'EXACT',
          weight_snapshots: null,
          family_participants: null,
          original_custom_amounts: originalCurrencyFields
            ? rowsToCustomAmounts(exactRows) : undefined,
          custom_amounts: originalCurrencyFields
            ? undefined : rowsToCustomAmounts(exactRows),
        };
      } else {
        if (explicitSplit && splitSel.length === 0) {
          return toast.show('Choose at least one participant.', 'error');
        }
        const allSelected = trip.members.length > 0 && splitSel.length === trip.members.length;
        // At least one member of every ticked family must take part (both split modes).
        for (const sid of splitSel) {
          const m = trip.members.find((x) => x.id === sid);
          if (m && m.kind === 'family') {
            const fam = familyMemberIds(m);
            const excl = familyExcluded[sid] || [];
            if (fam.length > 1 && fam.every((rid) => excl.includes(rid))) {
              setSaving(false);
              return toast.show(`At least one member of ${m.name} must take part.`, 'error');
            }
          }
        }
        body = {
          ...amountFields, category: cat, description: desc, date, time: time || null,
          paid_by_member_id: paidBy,
          split_member_ids: explicitSplit ? [...splitSel] : allSelected ? [] : splitSel,
          split_mode: splitMode,
          weight_snapshots: null,
          family_participants: buildFamilyParticipants(trip.members, splitSel, splitMode, familyExcluded),
        };
      }
      if (note !== null) body.note = note;
      if (localCapture) {
        const item = makeExpenseOutboxItem(user!.id, trip, body, draftRef.current || undefined);
        draftRef.current = item.clientMutationId;
        await captureExpense(item, reviewId || undefined);
        toast.show('Saved on this device. Pending sync.', 'success');
        if (reviewId) {
          router.replace({ pathname: '/trip/[id]', params: { id, tab: 'expenses' } });
        } else {
          router.back();
        }
        return;
      }
      if (retryableOnline) {
        await sendOnlineForeignSave({ scope, body: makeRetryableExpensePayload(trip, body), receipt: receiptAsset, force });
        return;
      }
      const qs = force ? '?force=true' : '';
      const res = await api<any>(`/trips/${id}/expenses${qs}`, { method: 'POST', body });
      if (res.requires_confirmation) {
        setSaving(false);
        return setBudgetWarn(formatBudgetWarning(res));
      }
      await finishOnlineSave(res.expense?.id, receiptAsset);
    } catch (e: any) {
      toast.show(localCapture
        ? e?.message?.startsWith('Expense sync needs a connection')
          ? `${e.message} Nothing was saved on this device.`
          : 'Not saved on this device. Your form is still here; please try again.'
        : e.message || 'Could not save', 'error');
    }
    finally { savingRef.current = false; setSaving(false); }
  };

  if (!trip) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        {read ? <OfflineReadStatus result={read} onRetry={retryRead} /> : null}
        {read?.source === 'unavailable' ? (
          <EmptyState icon="alert" title={readFailureTitle(read)}
            body={read.error || 'Open this group online to save its roster on this device.'}
            ctaLabel="Retry" ctaIcon="refresh" onCta={retryRead}
            testID="ae-unavailable" />
        ) : <SkeletonCard count={4} />}
      </Screen>
    );
  }

  const toggleSplit = (mid: string) => setSplitSel((s) => s.includes(mid) ? s.filter((x) => x !== mid) : [...s, mid]);
  const toggleFamMember = (famId: string, memberId: string) =>
    setFamilyExcluded((s) => {
      const cur = s[famId] || [];
      const next = cur.includes(memberId) ? cur.filter((x) => x !== memberId) : [...cur, memberId];
      return { ...s, [famId]: next };
    });
  const displayNames = memberDisplayNames(trip.members);
  const enteredAmount = parseAmount(amount);
  const hasAllocationPreview = Number.isFinite(enteredAmount) && enteredAmount !== 0;
  const parsedAmount = hasAllocationPreview ? enteredAmount : 0;
  const exactRec = reconcile(exactRows, parsedAmount, expenseCurrency);
  const canonicalPreview = isForeign ? previewCanonicalAmount : parsedAmount;
  const amountPrecisionIssue = currencyPrecisionIssue(amount, expenseCurrency);

  return (
    <>
      <FormScreen>
          <View style={{ width: '100%', maxWidth: CONTENT_MAX_WIDTH, gap: SPACING.md }}>
          {read ? <OfflineReadStatus result={read} onRetry={retryRead} /> : null}
            {reviewError ? <T variant="caption" color={colors.warning} testID="ae-review-note">{reviewError}</T> : null}
            <CurrencyPicker
              testID="ae-currency"
              label="Expense currency"
              value={expenseCurrency}
              onChange={(value) => { setExpenseCurrency(value); setAmountError(null); }}
              helper={`Official group currency: ${trip.currency}`}
            />
            {isForeign && localCapture ? (
              <T variant="caption" color={colors.warning} testID="ae-foreign-offline">
                Conversion review needed after reconnecting.
              </T>
            ) : null}
            {currencyBlocked ? (
              <View
                testID="ae-currency-blocked"
                style={[styles.currencyNotice, { backgroundColor: colors.surfaceMuted, borderColor: colors.warning }]}
              >
                <Icon name="info" size={18} color={colors.warning} />
                <View style={{ flex: 1, gap: 3 }}>
                  <T variant="label">
                    {multiCurrencyCapability === 'disabled'
                      ? 'Currency conversion rollout is off'
                      : multiCurrencyCapability === 'loading'
                        ? 'Checking currency conversion'
                        : 'Connect to check currency conversion'}
                  </T>
                  <T variant="caption" muted>
                    {multiCurrencyCapability === 'disabled'
                      ? `This server has not enabled foreign-currency expenses yet.`
                      : multiCurrencyCapability === 'loading'
                        ? 'Checking the server before allowing a foreign-currency expense.'
                        : 'The server could not be reached. Retry when you are online.'}
                  </T>
                </View>
                {multiCurrencyCapability === 'unknown' ? (
                  <Button
                    label="Retry"
                    size="sm"
                    variant="secondary"
                    onPress={() => { void refreshRuntimeConfig().catch(() => {}); }}
                    testID="ae-currency-retry"
                  />
                ) : null}
                <TouchableOpacity
                  onPress={() => setExpenseCurrency(trip.currency)}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${trip.currency}`}
                >
                  <T color={colors.primary} style={{ fontFamily: FONTS.bodyBold }}>Use {trip.currency}</T>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Amount — prominent, currency-prefixed. Enter a leading minus for money coming back. */}
            <Card padding="lg" radius={RADIUS.xl}>
              <T variant="label" muted>{expenseCurrency} amount * (use a minus for money back)</T>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm, marginTop: 6 }}>
                <T style={{ fontFamily: FONTS.number, fontSize: 28, color: colors.textMuted }}>{expenseCurrency}</T>
                <Input
                  testID="ae-amount"
                  value={amount}
                  onChangeText={(value) => { setAmount(value); setAmountError(null); }}
                  keyboardType="numbers-and-punctuation"
                  placeholder={currencyAmountPlaceholder(expenseCurrency)}
                  accessibilityLabel={`${expenseCurrency} amount`}
                  error={amountError || amountPrecisionIssue}
                  errorTestID="ae-amount-precision"
                  focusOnError={!!amountError}
                  returnKeyType="next"
                  autoComplete="off"
                  containerStyle={styles.amountContainer}
                  fieldStyle={styles.amountField}
                  style={styles.amountInput}
                />
              </View>
              {canonicalPreview != null && refundExceedsSpend(canonicalPreview, tripNetSpend) ? (
                <T testID="ae-refund-warn" variant="caption" color={colors.warning} style={{ marginTop: 6 }}>{REFUND_WARNING}</T>
              ) : null}
            </Card>

            <Input
              testID="ae-desc"
              label="Description"
              value={desc}
              onChangeText={setDesc}
              placeholder="e.g. Dinner at The Leela"
              autoCapitalize="sentences"
              returnKeyType="next"
            />
            <ExpenseNoteField key={`${user?.id}:${id}:${reviewId ?? ''}`} testID="ae-note" value={noteDraft}
              onChangeText={setNoteDraft} initiallyExpanded={!!reviewItem?.payload.note} />

            {/* Category */}
            <View>
              <T variant="label" muted>Category *</T>
              <CategoryPicker value={cat} onChange={setCat} testID="ae-category" />
            </View>

            {/* Date (calendar picker) + optional time, side by side */}
            <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
              <DateField
                testID="ae-date"
                label="Date *"
                value={dateDisplay}
                onChangeText={(value) => { setDateDisplay(value); setDateError(null); }}
                error={dateError}
                containerStyle={{ flex: 1 }}
              />
              <TimeField testID="ae-time" label="Time" value={time} onChange={setTime} containerStyle={{ flex: 1 }} />
            </View>

            {showExchangeRate ? (
              <ExchangeRatePanel
                key={quoteAttempt}
                testID="ae-exchange-rate"
                enabled={multiCurrencyExpensesEnabled && !offlineView}
                amount={amount}
                sourceCurrency={expenseCurrency}
                targetCurrency={trip.currency}
                date={toISO(dateDisplay)}
                onApprovalChange={handleApprovalChange}
                onQuoteChange={handleQuoteChange}
                returnKeyType={splitMode === 'EXACT' ? 'next' : 'done'}
              />
            ) : null}

            {/* Paid by */}
            <View>
              <T variant="label" muted style={{ marginBottom: SPACING.xs }}>Paid by *</T>
              <View style={{ gap: SPACING.xs }}>
                {trip.members.map((m) => {
                  const sel = paidBy === m.id;
                  return (
                    <TouchableOpacity key={m.id} onPress={() => setPaidBy(m.id)} testID={`ae-paid-${m.id}`}
                      style={[styles.row, { backgroundColor: sel ? colors.surfaceMuted : colors.surface, borderColor: sel ? colors.primary : colors.border }]}>
                      <Icon name={sel ? 'radio-on' : 'radio-off'} size={20} color={sel ? colors.primary : colors.textMuted} />
                      <T style={{ flex: 1 }}>{displayNames[m.id]}</T>
                      <T variant="caption" muted>{m.kind}</T>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Split mode — chosen up front, before the who/how-much controls it drives. */}
            <SplitModeSelector
              value={splitMode}
              onChange={setSplitMode}
              subLabel={splitPreviewLabel({
                amount: parseFloat(amount), mode: splitMode, members: trip.members, splitSel, weightOverrides, currency: expenseCurrency, familyExcluded, payerId: paidBy,
                exactShares: resolveEntityShares(exactRows, expenseCurrency), names: displayNames,
              })}
            />

            {/* Split */}
            <View>
              {splitMode === 'EXACT' ? (
              <ExactSplitEditor
                members={trip.members} currency={expenseCurrency} total={parsedAmount}
                initialRows={exactRows} onChange={setExactRows} displayNames={displayNames}
                payerId={paidBy}
              />
              ) : (
              <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <T variant="label" muted>Split among</T>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <TouchableOpacity testID="ae-split-all-btn" onPress={() => setSplitSel(trip.members.map((m) => m.id))}>
                    <T color={colors.primary} style={{ fontWeight: '700' }}>Select all</T>
                  </TouchableOpacity>
                  <TouchableOpacity testID="ae-split-none-btn" onPress={() => setSplitSel([])}>
                    <T muted style={{ fontWeight: '700' }}>None</T>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={{ gap: SPACING.xs, marginTop: SPACING.xs }}>
                {trip.members.map((m) => {
                  const active = splitSel.includes(m.id);
                  const isFamily = m.kind === 'family';
                  const fullSize = Math.max(1, m.family_members.length);
                  const roster = isFamily ? familyMemberIds(m) : [];
                  const rosterNames = isFamily ? familyMemberDisplayNames(m) : [];
                  const excluded = familyExcluded[m.id] || [];
                  const includedCount = roster.filter((rid) => !excluded.includes(rid)).length;
                  const familyAllocations = isFamily && active && includedCount > 0 && hasAllocationPreview
                    ? familyMemberAllocations(
                      parsedAmount, trip.members, splitSel, weightOverrides, m.id,
                      splitMode, familyExcluded, paidBy,
                    )
                    : {};
                  const familyAllocationLabel = roster
                    .map((rid, index) => ({ rid, index }))
                    .filter(({ rid }) => Object.prototype.hasOwnProperty.call(familyAllocations, rid))
                    .map(({ rid, index }) => `${rosterNames[index]} ${formatMoney(familyAllocations[rid], { currency: expenseCurrency })}`)
                    .join(' · ');
                  return (
                    <View key={m.id} style={[styles.row, { backgroundColor: active ? colors.surfaceMuted : colors.surface, borderColor: active ? colors.primary : colors.border, flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
                      <TouchableOpacity onPress={() => toggleSplit(m.id)} testID={`ae-split-${m.id}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
                        <Icon name={active ? 'checkbox-on' : 'checkbox-off'} size={20} color={active ? colors.primary : colors.textMuted} />
                        <T style={{ flex: 1 }}>{displayNames[m.id]}</T>
                      </TouchableOpacity>
                      {active && isFamily && fullSize > 1 && (
                        <View style={{ paddingLeft: 28, gap: 8 }}>
                          {/* Who took part: unchecked members owe 0. Per-Person (PER_CAPITA) counts the
                              family by its INVOLVED members, so its total shrinks and each sharer owes the
                              per-human cost (§5-A). Per-Family keeps the flat entity total and only splits
                              it among those who shared. */}
                          <T variant="caption" muted>Who took part?</T>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                            {roster.map((rid, i) => {
                              const inc = !excluded.includes(rid);
                              return (
                                <TouchableOpacity key={rid} testID={`ae-fammem-${m.id}-${i}`}
                                  onPress={() => toggleFamMember(m.id, rid)}
                                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                  <Icon name={inc ? 'checkbox-on' : 'checkbox-off'} size={18} color={inc ? colors.primary : colors.textMuted} />
                                  <T variant="caption" color={inc ? colors.textMain : colors.textMuted}>{rosterNames[i]}</T>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                          {includedCount === 0 ? (
                            <T variant="caption" color={colors.danger}>At least one member must take part.</T>
                          ) : familyAllocationLabel ? (
                            <T variant="caption" muted testID={`ae-fam-preview-${m.id}`}>
                              {familyAllocationLabel}{excluded.length ? ' (excluded owe 0)' : ''}
                            </T>
                          ) : null}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
              <T variant="caption" muted style={{ marginTop: SPACING.xs }}>
                {splitMode === 'PER_CAPITA'
                  ? 'All selected by default — uncheck anyone to exclude. Cost is divided by total people (families count by size).'
                  : 'All selected by default — uncheck anyone to exclude. Cost is divided equally per family/individual, regardless of size.'}
              </T>
              </>
              )}
            </View>

            {/* Receipt */}
            <View>
              <T variant="label" muted style={{ marginBottom: SPACING.xs }}>Receipt (optional)</T>
              {localCapture ? <T variant="caption" muted testID="ae-receipt-after-sync">
                Attach a receipt after this transaction syncs.
              </T> : null}
              {receiptAsset ? (
                <View>
                  <TouchableOpacity testID="receipt-view" activeOpacity={0.85} onPress={() => setViewerOpen(true)} accessibilityLabel="View receipt">
                    <Image source={{ uri: receiptAsset.uri }} style={{ width: '100%', height: 200, borderRadius: RADIUS.lg }} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setReceiptAsset(null)} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
                    <T color={colors.danger} style={{ fontWeight: '700' }}>Remove</T>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity testID="ae-receipt" onPress={pickFromLibrary} disabled={offlineView || localCapture}
                  style={[styles.receiptBtn, { backgroundColor: colors.surface, borderColor: colors.border }]} accessibilityRole="button" accessibilityLabel="Attach receipt image">
                  <Icon name="image-plus" size={18} color={colors.primary} />
                  <T color={colors.primary} style={{ fontWeight: '700' }}>Attach image</T>
                </TouchableOpacity>
              )}
            </View>

            <ReceiptViewer uri={receiptAsset?.uri ?? null} visible={viewerOpen} onClose={() => setViewerOpen(false)} />

            {onlineRetry ? (
              <T variant="caption" color={colors.warning}>The server may have received this transaction. Retry the original save to confirm.</T>
            ) : null}
            <Button
              label={onlineRetry ? 'Retry original save' : localCapture ? 'Save on device' : 'Save transaction'}
              icon="check"
              onPress={() => onlineRetry ? retryOnlineForeignSave(onlineRetry) : submit(false)}
              loading={saving}
              disabled={onlineRetry
                ? foreignOffline || read?.source !== 'live'
                : noteTooLong || saveNeedsLiveRead || (!!reviewId && !localCapture)
                  || !!amountPrecisionIssue || currencyBlocked || conversionPending || (splitMode === 'EXACT' && !exactRec.isValid)}
              fullWidth size="lg" testID="ae-submit" style={{ marginTop: SPACING.sm }}
            />
          </View>
      </FormScreen>

      <ConfirmModal
        visible={receiptWarn}
        title="Receipt after sync"
        message="This image is not saved with the pending transaction. Save without a receipt, then attach it after sync?"
        onRequestClose={() => setReceiptWarn(false)}
        actions={[
          { label: 'Keep editing', variant: 'cancel', onPress: () => setReceiptWarn(false) },
          { label: 'Save without receipt', variant: 'primary', onPress: () => {
            setReceiptWarn(false); void submit(false, true);
          } },
        ]}
      />
      <ConfirmModal
        visible={!!budgetWarn}
        title="Budget warning"
        message={budgetWarn || undefined}
        onRequestClose={() => { onlineBudgetSave.current = null; setBudgetWarn(null); }}
        actions={[
          { label: 'Cancel', variant: 'cancel', onPress: () => { onlineBudgetSave.current = null; setBudgetWarn(null); } },
          { label: 'Save anyway', variant: 'primary', onPress: () => {
            const request = onlineBudgetSave.current;
            onlineBudgetSave.current = null;
            setBudgetWarn(null);
            if (request) void retryOnlineForeignSave(request);
            else void submit(true);
          } },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  amountContainer: { flex: 1 },
  amountField: { backgroundColor: 'transparent', borderRadius: RADIUS.md },
  amountInput: { fontFamily: FONTS.numberBold, fontSize: 44, letterSpacing: -1, paddingVertical: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1,
  },
  currencyNotice: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1,
  },
  receiptBtn: {
    flexDirection: 'row', gap: 8, padding: SPACING.md, borderRadius: RADIUS.md,
    borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center',
  },
});
