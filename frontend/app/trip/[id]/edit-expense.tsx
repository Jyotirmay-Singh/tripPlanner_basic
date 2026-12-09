import { isCategoryName } from '../../../src/categories';
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, TouchableOpacity, StyleSheet,
  Image, Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  api, readExpenses, uploadReceipt, deleteReceipt, receiptUrl, getToken, getExpense,
} from '../../../src/api';
import type { ExchangeRateMode, ExchangeRateQuote, ManualExchangeInput } from '../../../src/api';
import { useAuth } from '../../../src/AuthContext';
import { useTheme } from '../../../src/ThemeContext';
import { SPACING, RADIUS, FONTS, CONTENT_MAX_WIDTH } from '../../../src/theme';
import T from '../../../src/T';
import ExpenseNoteField, { ExpenseNoteText } from '../../../src/ExpenseNoteField';
import { EXPENSE_NOTE_LIMIT, expenseNoteLength, normalizeExpenseNote } from '../../../src/expenseNote';
import SplitModeSelector, { SplitMode, splitPreviewLabel } from '../../../src/SplitModeSelector';
import ExactSplitEditor from '../../../src/ExactSplitEditor';
import { ExactRow, buildExactRows, reconcile, resolveEntityShares, rowsToCustomAmounts } from '../../../src/exactSplit';
import { canModifyExpense } from '../../../src/permissions';
import { memberDisplayNames, familyMemberDisplayNames } from '../../../src/displayNames';
import { buildFamilyParticipants, excludedFromParticipants, familyMemberAllocations, familyMemberIds } from '../../../src/familyParticipation';
import { formatBudgetWarning, formatMoney } from '../../../src/format';
import { parseAmount, isValidAmount, refundExceedsSpend, REFUND_WARNING } from '../../../src/signedAmount';
import {
  applyExpenseEditConversionContract,
  requiresMultiCurrencyCapabilityForEdit,
} from '../../../src/expenseConversionPayload';
import {
  currencyAmountPlaceholder,
  currencyPrecisionIssue,
  roundWholeMoney,
} from '../../../src/currencies';
import ReceiptViewer from '../../../src/ReceiptViewer';
import ConfirmModal from '../../../src/ConfirmModal';
import FinancialReviewSheet from '../../../src/FinancialReviewSheet';
import { guardedTrip, type ReviewRequest } from '../../../src/financialReview';
import { ddmmyyToDDMMYYYY, ddmmyyyyToDDMMYY, toISO } from '../../../src/date';
import {
  FormScreen, Screen, Card, Button, Input, CategoryPicker, Icon, SkeletonCard, useToast,
  CurrencyPicker, DateField, TimeField, ExchangeRatePanel,
} from '../../../src/ui';
import type { ApprovedConversion, LockedConversion } from '../../../src/ui';

type Member = { id: string; name: string; kind: string; family_members: string[]; family_member_ids?: string[];
  family_member_user_ids?: (string | null)[] | null };
type Trip = { id: string; name: string; currency: string; owner_id: string; admin_ids: string[]; members: Member[];
  expense_settlement_activation_version?: number; financial_write_guard_version?: number };
type Expense = {
  id: string; amount: number; currency?: string; category: string;
  description?: string; note?: string | null; date: string; time?: string | null; paid_by_member_id: string;
  split_member_ids: string[]; split_mode?: SplitMode;
  weight_snapshots?: Record<string, number> | null; receipt_base64?: string | null;
  family_participants?: Record<string, string[]> | null;
  custom_amounts?: Record<string, number> | null;
  receipt_id?: string | null; has_receipt?: boolean;
  created_by?: string | null;
  original_amount?: string | number | null;
  original_currency?: string | null;
  original_custom_amounts?: Record<string, string | number> | null;
  exchange_rate?: string | number | null;
  exchange_rate_requested_date?: string | null;
  exchange_rate_date?: string | null;
  exchange_rate_provider?: string | null;
  exchange_rate_mode?: ExchangeRateMode | null;
  exchange_rate_stale?: boolean;
  manual_input_type?: ManualExchangeInput | null;
  manual_input_value?: string | number | null;
  conversion_version?: number;
};

function numericMap(values?: Record<string, string | number> | null): Record<string, number> | null {
  if (!values) return null;
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)]));
}

function storedExactAmounts(expense: Expense) {
  return expense.original_custom_amounts ?? (expense.custom_amounts
    ? Object.fromEntries(Object.entries(expense.custom_amounts).map(([key, value]) => [key, Math.abs(value)]))
    : null);
}

function sameSelection(left: string[], right: string[]) {
  const rightIds = new Set(right);
  return left.length === right.length && left.every((id) => rightIds.has(id));
}

function exactMapKey(
  values: Record<string, string | number> | null | undefined,
  currency: string,
): string {
  void currency;
  return JSON.stringify(Object.entries(values || {})
    .map(([key, value]) => [key, String(roundWholeMoney(Number(value)))])
    .sort(([left], [right]) => String(left).localeCompare(String(right))));
}

function amountKey(value: string | number, currency: string): string {
  const parsed = Number(value);
  void currency;
  return Number.isFinite(parsed)
    ? String(roundWholeMoney(parsed))
    : String(value);
}

export default function EditExpense() {
  const { id, eid } = useLocalSearchParams<{ id: string; eid: string }>();
  const { colors } = useTheme();
  const {
    user,
    multiCurrencyCapability,
    multiCurrencyExpensesEnabled,
    refreshRuntimeConfig,
  } = useAuth();
  const router = useRouter();
  const { show: showToast } = useToast();
  const expenseScope = `${user?.id}:${id}:${eid}`;
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [financialRequest, setFinancialRequest] = useState<ReviewRequest | null>(null);
  const [createdBy, setCreatedBy] = useState<string | null | undefined>(undefined);
  const [loadedExpense, setLoadedExpense] = useState<Expense | null>(null);
  const [lockedConversion, setLockedConversion] = useState<LockedConversion | null>(null);
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [expenseCurrency, setExpenseCurrency] = useState('INR');
  // Net of every OTHER transaction's signed amount — drives the soft "refund > spend" warning only.
  const [tripNetSpendExcl, setTripNetSpendExcl] = useState(0);
  const [desc, setDesc] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [cat, setCat] = useState<string>('Food');
  // Date held in display form (dd/mm/yyyy) for the picker; converted to stored DD-MM-YY at save.
  const [dateDisplay, setDateDisplay] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);
  const [time, setTime] = useState('');
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [splitSel, setSplitSel] = useState<string[]>([]);
  const [splitMode, setSplitMode] = useState<SplitMode>('PER_CAPITA');
  const [weightOverrides, setWeightOverrides] = useState<Record<string, number>>({});
  // famId -> excluded member ids (default empty = everyone participates).
  const [familyExcluded, setFamilyExcluded] = useState<Record<string, string[]>>({});
  // Phase 22 — EXACT: person-level rows, rehydrated from the stored custom_amounts on load.
  const [exactRows, setExactRows] = useState<ExactRow[]>([]);
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [newAsset, setNewAsset] = useState<{ uri: string; mimeType?: string; fileName?: string } | null>(null);
  const [hadReceipt, setHadReceipt] = useState(false);
  const [receiptRemoved, setReceiptRemoved] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [budgetWarn, setBudgetWarn] = useState<string | null>(null);
  const [approvedConversion, setApprovedConversion] = useState<ApprovedConversion | null>(null);
  const [previewCanonicalAmount, setPreviewCanonicalAmount] = useState<number | null>(null);
  const [requoteRequired, setRequoteRequired] = useState(false);
  const handleApprovalChange = useCallback((value: ApprovedConversion | null) => {
    setApprovedConversion(value);
  }, []);
  const handleQuoteChange = useCallback((quote: ExchangeRateQuote | null) => {
    setPreviewCanonicalAmount(quote ? Number(quote.target_amount) : null);
  }, []);
  const handleRequoteRequired = useCallback((required: boolean) => {
    setRequoteRequired(required);
  }, []);

  useEffect(() => {
    void refreshRuntimeConfig().catch(() => {});
  }, [refreshRuntimeConfig]);

  useEffect(() => {
    if (!user?.id || !id || !eid) return;
    let active = true;
    (async () => {
      const [t, e, exps] = await Promise.all([
        api<Trip>(`/trips/${id}`),
        getExpense<Expense>(id, eid),
        readExpenses<Expense>(id),
      ]);
      if (!active) return;
      setTrip(t);
      setLoadedExpense(e);
      setTripNetSpendExcl(exps.items.filter((x) => x.id !== eid).reduce((s, x) => s + x.amount, 0));
      setCreatedBy(e.created_by ?? null);
      const sourceAmount = e.original_amount ?? e.amount;
      const sourceCurrency = e.original_currency || e.currency || t.currency || 'INR';
      setAmount(String(sourceAmount)); setDesc(e.description || '');
      setNoteDraft(e.note ?? '');
      setExpenseCurrency(sourceCurrency);
      setCat(e.category); setDateDisplay(ddmmyyToDDMMYYYY(e.date)); setTime(e.time || '');
      setPaidBy(e.paid_by_member_id);
      const allIds = t.members.map((m) => m.id);
      setSplitSel(e.split_member_ids && e.split_member_ids.length ? e.split_member_ids : allIds);
      setSplitMode(e.split_mode || 'PER_CAPITA');
      setWeightOverrides(e.weight_snapshots || {});
      setFamilyExcluded(excludedFromParticipants(t.members, e.family_participants));
      setExactRows(buildExactRows(t.members, numericMap(storedExactAmounts(e))));
      if (e.conversion_version != null) {
        setLockedConversion({
          version: e.conversion_version,
          sourceAmount: String(sourceAmount),
          sourceCurrency,
          targetAmount: e.amount,
          targetCurrency: t.currency || 'INR',
          requestedDate: e.exchange_rate_requested_date || toISO(ddmmyyToDDMMYYYY(e.date)) || '',
          effectiveDate: e.exchange_rate_date || e.exchange_rate_requested_date || null,
          rate: String(e.exchange_rate ?? 1),
          provider: e.exchange_rate_provider || 'identity',
          mode: e.exchange_rate_mode || 'automatic',
          stale: !!e.exchange_rate_stale,
          manualInputType: e.manual_input_type || null,
          manualInputValue: e.manual_input_value == null ? null : String(e.manual_input_value),
        });
      } else {
        setLockedConversion(null);
      }
      const has = !!(e.has_receipt || e.receipt_id || e.receipt_base64);
      setHadReceipt(has);
      setReceiptRemoved(false);
      setReceiptUri(null);
      setNewAsset(null);
      setLoadedScope(expenseScope);
      if (has) {
        const token = await getToken();
        if (active && token) setReceiptUri(receiptUrl(id, eid, token));
      }
    })().catch((error) => { if (active) showToast(error?.message || 'Could not load transaction', 'error'); });
    return () => { active = false; };
  }, [id, eid, expenseScope, showToast, user?.id]);

  const applyAsset = (r: ImagePicker.ImagePickerResult) => {
    if (!r.canceled && r.assets[0]?.uri) {
      const a = r.assets[0];
      setNewAsset({ uri: a.uri, mimeType: a.mimeType || 'image/jpeg', fileName: a.fileName ?? undefined });
      setReceiptUri(a.uri);
      setReceiptRemoved(false);
    }
  };

  const pickFromLibrary = async () => {
    if (Platform.OS === 'ios') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return showToast('Allow photo access to attach a receipt.', 'error');
    }
    applyAsset(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.4, allowsEditing: true }));
  };

  const note = normalizeExpenseNote(noteDraft);
  const savedNote = normalizeExpenseNote(loadedExpense?.note);
  const noteTooLong = expenseNoteLength(note) > EXPENSE_NOTE_LIMIT;
  const noteUpdate = note === savedNote ? {} : { note };
  const shouldOnlySaveNote = () => {
    if (!trip || !loadedExpense || note === savedNote || newAsset || (hadReceipt && receiptRemoved) || requoteRequired) {
      return false;
    }
    const sourceAmount = String(loadedExpense.original_amount ?? loadedExpense.amount);
    const sourceCurrency = loadedExpense.original_currency || loadedExpense.currency || trip.currency;
    if ((amount !== sourceAmount && parseAmount(amount) !== Number(sourceAmount))
        || expenseCurrency !== sourceCurrency || desc !== (loadedExpense.description || '')
        || cat !== loadedExpense.category || dateDisplay !== ddmmyyToDDMMYYYY(loadedExpense.date)
        || time !== (loadedExpense.time || '') || paidBy !== loadedExpense.paid_by_member_id
        || splitMode !== (loadedExpense.split_mode || 'PER_CAPITA')) {
      return false;
    }
    if (splitMode === 'EXACT') {
      return exactMapKey(rowsToCustomAmounts(exactRows), expenseCurrency)
        === exactMapKey(storedExactAmounts(loadedExpense), sourceCurrency);
    }
    const originalSelection = loadedExpense.split_member_ids?.length
      ? loadedExpense.split_member_ids : trip.members.map((member) => member.id);
    const originalExclusions = excludedFromParticipants(trip.members, loadedExpense.family_participants);
    return sameSelection(splitSel, originalSelection)
      && splitSel.every((id) => sameSelection(familyExcluded[id] || [], originalExclusions[id] || []));
  };
  const noteOnlySave = shouldOnlySaveNote();

  const save = async (force = false) => {
    if (noteTooLong || saving || loadedScope !== expenseScope) return;
    if (noteOnlySave) {
      setSaving(true);
      try {
        await api(`/trips/${id}/expenses/${eid}`, { method: 'PATCH', body: { note } });
        router.back();
      } catch (error: any) { showToast(error.message || 'Could not save the note', 'error'); }
      finally { setSaving(false); }
      return;
    }
    if (!isCategoryName(cat)) { showToast('Choose an approved category before saving.', 'error'); return; }
    if (!trip || !paidBy || !loadedExpense) return;
    const isForeign = expenseCurrency !== trip.currency;
    const precisionIssue = currencyPrecisionIssue(amount, expenseCurrency);
    if (precisionIssue) {
      setAmountError(precisionIssue);
      return showToast(precisionIssue, 'error');
    }
    const a = parseAmount(amount);
    if (!isValidAmount(a)) {
      setAmountError('Enter a non-zero amount');
      return showToast('Enter a non-zero amount', 'error');
    }
    setAmountError(null);
    const date = ddmmyyyyToDDMMYY(dateDisplay);  // -> stored DD-MM-YY (format unchanged)
    if (!date) {
      setDateError('Enter a valid date as dd/mm/yyyy');
      return showToast('Enter a valid date as dd/mm/yyyy', 'error');
    }
    setDateError(null);
    const baselineAmount = Number(loadedExpense.original_amount ?? loadedExpense.amount);
    const baselineCurrency = loadedExpense.original_currency
      || loadedExpense.currency || trip.currency;
    const amountChanged =
      amountKey(a, expenseCurrency) !== amountKey(baselineAmount, baselineCurrency);
    const currencyChanged = expenseCurrency !== baselineCurrency;
    const dateChanged = date !== loadedExpense.date;
    const conversionInputsChanged = amountChanged || currencyChanged || dateChanged;
    const currentExact = splitMode === 'EXACT' ? rowsToCustomAmounts(exactRows) : null;
    const baselineExact = storedExactAmounts(loadedExpense);
    const exactChanged = splitMode === 'EXACT'
      && (
        loadedExpense.split_mode !== 'EXACT'
        || exactMapKey(currentExact, expenseCurrency)
          !== exactMapKey(baselineExact, baselineCurrency)
      );
    const capabilityRequired = requiresMultiCurrencyCapabilityForEdit({
      tripCurrency: trip.currency,
      sourceCurrency: expenseCurrency,
      baselineSourceCurrency: baselineCurrency,
      hasLockedConversion: !!lockedConversion,
      conversionInputsChanged,
      exactChanged,
      requoteRequired,
    });
    if (capabilityRequired && multiCurrencyCapability !== 'enabled') {
      const message = multiCurrencyCapability === 'disabled'
        ? 'Currency conversion changes are disabled by the server rollout setting.'
        : 'Could not verify currency conversion. Check your connection and try again.';
      return showToast(message, 'error');
    }
    if (isForeign && (conversionInputsChanged || requoteRequired) && !approvedConversion) {
      return showToast('Review and approve the updated conversion before saving.', 'error');
    }
    setSaving(true);
    try {
      let body: any;
      if (splitMode === 'EXACT') {
        // Phase 22 hard rule (mirror of the backend 422): amounts must add up to the total.
        if (!reconcile(exactRows, a, expenseCurrency).isValid) {
          setSaving(false);
          return showToast('Assigned amounts must add up to the total.', 'error');
        }
        const shares = resolveEntityShares(exactRows, expenseCurrency);
        body = {
          amount: a, currency: expenseCurrency, category: cat, description: desc, date, time: time || null,
          paid_by_member_id: paidBy,
          split_member_ids: Object.keys(shares),
          split_mode: 'EXACT',
          weight_snapshots: null,
          family_participants: null,
          custom_amounts: rowsToCustomAmounts(exactRows),
        };
      } else {
        const allSelected = trip.members.length > 0 && splitSel.length === trip.members.length;
        // Legacy weight_snapshots back-compat: the headcount picker UI is gone, but preserve any
        // per-family weight this expense already carried so editing doesn't silently wipe it.
        const snapshots: Record<string, number> = {};
        if (splitMode === 'PER_CAPITA') {
          for (const sid of splitSel) {
            const m = trip.members.find((x) => x.id === sid);
            if (m && m.kind === 'family' && weightOverrides[sid]) {
              const fullSize = Math.max(1, m.family_members.length);
              if (weightOverrides[sid] !== fullSize) snapshots[sid] = weightOverrides[sid];
            }
          }
        }
        // At least one member of every ticked family must take part (both split modes).
        for (const sid of splitSel) {
          const m = trip.members.find((x) => x.id === sid);
          if (m && m.kind === 'family') {
            const fam = familyMemberIds(m);
            const excl = familyExcluded[sid] || [];
            if (fam.length > 1 && fam.every((rid) => excl.includes(rid))) {
              setSaving(false);
              return showToast(`At least one member of ${m.name} must take part.`, 'error');
            }
          }
        }
        body = {
          amount: a, currency: expenseCurrency, category: cat, description: desc, date, time: time || null,
          paid_by_member_id: paidBy,
          split_member_ids: allSelected ? [] : splitSel,
          split_mode: splitMode,
          weight_snapshots: Object.keys(snapshots).length ? snapshots : null,
          family_participants: buildFamilyParticipants(trip.members, splitSel, splitMode, familyExcluded),
          custom_amounts: null,  // clear any stale EXACT amounts when saving in another mode
        };
      }
      body = applyExpenseEditConversionContract({
        body: { ...body, ...noteUpdate },
        multiCurrencyEnabled: multiCurrencyExpensesEnabled,
        originalAmount: a,
        sourceCurrency: expenseCurrency,
        conversionInputsChanged,
        amountChanged,
        currencyChanged,
        dateChanged,
        splitMode,
        exactChanged,
        originalCustomAmounts: currentExact,
        approvedConversion: approvedConversion?.request,
        expectedConversionVersion: loadedExpense.conversion_version ?? 0,
      });
      if (force) body.force = true;
      let result: any;
      try {
        result = await api<any>(`/trips/${id}/expenses/${eid}`, { method: 'PATCH', body });
      } catch (failure: any) {
        if (guardedTrip(trip) && failure.detailCode === 'settlement_correction_required') {
          setFinancialRequest({ operation: 'replace_expense', target_id: eid,
            changes: Object.fromEntries(Object.entries(body).filter(([key]) => !['force', 'description', 'category', 'time', 'note'].includes(key))) });
          return;
        }
        throw failure;
      }
      if (result?.requires_confirmation) {
        setSaving(false);
        setBudgetWarn(formatBudgetWarning(result));
        return;
      }
      if (newAsset) {
        await uploadReceipt(id, eid, newAsset);
      } else if (hadReceipt && receiptRemoved) {
        await deleteReceipt(id, eid);
      }
      router.back();
    } catch (e: any) { showToast(e.message || 'Could not save', 'error'); }
    finally { setSaving(false); }
  };

  const doDelete = async () => {
    setConfirmDelete(false);
    if (guardedTrip(trip)) {
      setFinancialRequest({ operation: 'void_expense', target_id: eid, changes: {} });
      return;
    }
    try { await api(`/trips/${id}/expenses/${eid}`, { method: 'DELETE' }); router.back(); }
    catch (e: any) { showToast(e.message || 'Delete failed', 'error'); }
  };

  if (!trip || !loadedExpense || loadedScope !== expenseScope) {
    return (
      <Screen edges={['left', 'right', 'bottom']}><SkeletonCard count={4} /></Screen>
    );
  }

  const canModify = canModifyExpense(
    { created_by: createdBy }, user?.id, trip, user?.is_super_admin === true,
  );
  const toggleSplit = (mid: string) => setSplitSel((s) => s.includes(mid) ? s.filter((x) => x !== mid) : [...s, mid]);
  const toggleFamMember = (famId: string, memberId: string) =>
    setFamilyExcluded((s) => {
      const cur = s[famId] || [];
      const next = cur.includes(memberId) ? cur.filter((x) => x !== memberId) : [...cur, memberId];
      return { ...s, [famId]: next };
    });
  const displayNames = memberDisplayNames(trip.members);
  const parsedAmount = Number.isFinite(parseAmount(amount)) ? parseAmount(amount) : 0;
  const exactRec = reconcile(exactRows, parsedAmount, expenseCurrency);
  const isForeign = expenseCurrency !== trip.currency;
  const baselineAmount = Number(loadedExpense.original_amount ?? loadedExpense.amount);
  const baselineCurrency = loadedExpense.original_currency
    || loadedExpense.currency || trip.currency;
  const conversionInputsChanged =
    amountKey(parsedAmount, expenseCurrency) !== amountKey(baselineAmount, baselineCurrency)
    || expenseCurrency !== baselineCurrency
    || ddmmyyyyToDDMMYY(dateDisplay) !== loadedExpense.date;
  const currentExact = splitMode === 'EXACT' ? rowsToCustomAmounts(exactRows) : null;
  const baselineExact = storedExactAmounts(loadedExpense);
  const exactChanged = splitMode === 'EXACT'
    && (
      loadedExpense.split_mode !== 'EXACT'
      || exactMapKey(currentExact, expenseCurrency)
        !== exactMapKey(baselineExact, baselineCurrency)
    );
  const capabilityRequired = requiresMultiCurrencyCapabilityForEdit({
    tripCurrency: trip.currency,
    sourceCurrency: expenseCurrency,
    baselineSourceCurrency: baselineCurrency,
    hasLockedConversion: !!lockedConversion,
    conversionInputsChanged,
    exactChanged,
    requoteRequired,
  });
  const currencyBlocked = capabilityRequired && multiCurrencyCapability !== 'enabled';
  const conversionPending = isForeign && multiCurrencyExpensesEnabled
    && requoteRequired && !approvedConversion;
  const canonicalPreview = isForeign
    ? (previewCanonicalAmount ?? (!requoteRequired ? lockedConversion?.targetAmount ?? null : null))
    : parsedAmount;
  const amountPrecisionIssue = currencyPrecisionIssue(amount, expenseCurrency);

  return (
    <>
      <FormScreen>
          <View style={{ width: '100%', maxWidth: CONTENT_MAX_WIDTH, gap: SPACING.md }}>
            {!canModify && (
              <View testID="expense-readonly-note" style={[styles.readonlyNote, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
                <Icon name="lock" size={16} color={colors.textMuted} />
                <T variant="caption" muted style={{ flex: 1 }}>
                  Only the person who added this transaction, their family members, or a group admin can edit it.
                </T>
              </View>
            )}

            <CurrencyPicker
              testID="ee-currency"
              label="Expense currency"
              value={expenseCurrency}
              onChange={(value) => { setExpenseCurrency(value); setAmountError(null); }}
              disabled={!canModify}
              helper={`Official group currency: ${trip.currency}`}
            />
            {currencyBlocked ? (
              <View
                testID="ee-currency-blocked"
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
                      ? 'This server has not enabled foreign-currency expenses yet.'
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
                    testID="ee-currency-retry"
                  />
                ) : null}
                {canModify ? (
                  <TouchableOpacity
                    onPress={() => setExpenseCurrency(trip.currency)}
                    accessibilityRole="button"
                    accessibilityLabel={`Use ${trip.currency}`}
                  >
                    <T color={colors.primary} style={{ fontFamily: FONTS.bodyBold }}>Use {trip.currency}</T>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            <Card padding="lg" radius={RADIUS.xl}>
              <T variant="label" muted>{expenseCurrency} amount * (use a minus for money back)</T>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm, marginTop: 6 }}>
                <T style={{ fontFamily: FONTS.number, fontSize: 28, color: colors.textMuted }}>{expenseCurrency}</T>
                <Input
                  testID="ee-amount"
                  value={amount}
                  onChangeText={(value) => { setAmount(value); setAmountError(null); }}
                  keyboardType="numbers-and-punctuation"
                  editable={canModify}
                  placeholder={currencyAmountPlaceholder(expenseCurrency)}
                  accessibilityLabel={`${expenseCurrency} amount`}
                  error={amountError || amountPrecisionIssue}
                  errorTestID="ee-amount-precision"
                  focusOnError={!!amountError}
                  returnKeyType="next"
                  autoComplete="off"
                  containerStyle={styles.amountContainer}
                  fieldStyle={styles.amountField}
                  style={styles.amountInput}
                />
              </View>
              {canonicalPreview != null && refundExceedsSpend(canonicalPreview, tripNetSpendExcl) ? (
                <T testID="ee-refund-warn" variant="caption" color={colors.warning} style={{ marginTop: 6 }}>{REFUND_WARNING}</T>
              ) : null}
            </Card>

            <Input
              testID="ee-desc"
              label="Description"
              value={desc}
              onChangeText={setDesc}
              autoCapitalize="sentences"
              returnKeyType="next"
            />
            {canModify ? (
              <ExpenseNoteField key={expenseScope} testID="ee-note" value={noteDraft}
                onChangeText={setNoteDraft} initiallyExpanded={savedNote !== null} />
            ) : <ExpenseNoteText value={savedNote} testID="ee-note-readonly" />}

            <View>
              <T variant="label" muted>Category *</T>
              <CategoryPicker disabled={!canModify} value={cat} onChange={setCat} testID="ee-category" />
            </View>

            {/* Date (calendar picker) + optional time, side by side */}
            <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
              <DateField
                testID="ee-date"
                label="Date *"
                value={dateDisplay}
                onChangeText={canModify
                  ? (value) => { setDateDisplay(value); setDateError(null); }
                  : () => {}}
                error={dateError}
                containerStyle={{ flex: 1 }}
              />
              <TimeField testID="ee-time" label="Time" value={time} onChange={setTime} editable={canModify} containerStyle={{ flex: 1 }} />
            </View>

            {multiCurrencyCapability === 'enabled'
              || !isForeign
              || (!!lockedConversion && !currencyBlocked) ? (
              <ExchangeRatePanel
                testID="ee-exchange-rate"
                enabled={multiCurrencyExpensesEnabled}
                amount={amount}
                sourceCurrency={expenseCurrency}
                targetCurrency={trip.currency}
                date={toISO(dateDisplay)}
                locked={lockedConversion}
                onApprovalChange={handleApprovalChange}
                onQuoteChange={handleQuoteChange}
                onRequoteRequiredChange={handleRequoteRequired}
                returnKeyType={splitMode === 'EXACT' ? 'next' : 'done'}
              />
            ) : null}

            <View>
              <T variant="label" muted style={{ marginBottom: SPACING.xs }}>Paid by *</T>
              <View style={{ gap: SPACING.xs }}>
                {trip.members.map((m) => {
                  const sel = paidBy === m.id;
                  return (
                    <TouchableOpacity key={m.id} onPress={() => setPaidBy(m.id)}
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
                  <TouchableOpacity onPress={() => setSplitSel(trip.members.map((m) => m.id))}>
                    <T color={colors.primary} style={{ fontWeight: '700' }}>Select all</T>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setSplitSel([])}>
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
                  const familyAllocations = isFamily && active && includedCount > 0
                    ? familyMemberAllocations(
                      parseFloat(amount), trip.members, splitSel, weightOverrides, m.id,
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
                      <TouchableOpacity onPress={() => toggleSplit(m.id)} testID={`ee-split-${m.id}`}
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
                                <TouchableOpacity key={rid} testID={`ee-fammem-${m.id}-${i}`}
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
                          ) : (
                            <T variant="caption" muted testID={`ee-fam-preview-${m.id}`}>
                              {familyAllocationLabel}{excluded.length ? ' (excluded owe 0)' : ''}
                            </T>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
              </>
              )}
            </View>

            <View>
              <T variant="label" muted style={{ marginBottom: SPACING.xs }}>Receipt</T>
              {receiptUri ? (
                <View>
                  <TouchableOpacity testID="receipt-view" activeOpacity={0.85} onPress={() => setViewerOpen(true)} accessibilityLabel="View receipt">
                    <Image source={{ uri: receiptUri }} style={{ width: '100%', height: 200, borderRadius: RADIUS.lg }} />
                  </TouchableOpacity>
                  {canModify && (
                    <TouchableOpacity onPress={() => { setReceiptUri(null); setNewAsset(null); setReceiptRemoved(true); }} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
                      <T color={colors.danger} style={{ fontWeight: '700' }}>Remove</T>
                    </TouchableOpacity>
                  )}
                </View>
              ) : canModify ? (
                <TouchableOpacity onPress={pickFromLibrary}
                  style={[styles.receiptBtn, { backgroundColor: colors.surface, borderColor: colors.border }]} accessibilityRole="button" accessibilityLabel="Attach receipt image">
                  <Icon name="image-plus" size={18} color={colors.primary} />
                  <T color={colors.primary} style={{ fontWeight: '700' }}>Attach image</T>
                </TouchableOpacity>
              ) : (
                <T variant="caption" muted>No receipt attached.</T>
              )}
            </View>

            <ReceiptViewer uri={receiptUri} visible={viewerOpen} onClose={() => setViewerOpen(false)} />

            {canModify && (
              <>
                <Button label="Save changes" icon="check" onPress={() => save(false)} loading={saving}
                  disabled={noteTooLong || (!noteOnlySave && (!!amountPrecisionIssue || currencyBlocked || conversionPending || (splitMode === 'EXACT' && !exactRec.isValid)))}
                  fullWidth size="lg" testID="ee-save" style={{ marginTop: SPACING.sm }} />
                <Button label="Delete transaction" icon="trash" variant="destructive" onPress={() => setConfirmDelete(true)} fullWidth testID="ee-delete" />
              </>
            )}
          </View>
      </FormScreen>

      <ConfirmModal
        visible={confirmDelete}
        title="Delete transaction?"
        message={guardedTrip(trip) ? 'Review the obligations to retire and coverage to reverse. Prior financial and receipt evidence stays in history.' : 'This permanently removes the transaction and its bill.'}
        onRequestClose={() => setConfirmDelete(false)}
        actions={[
          { label: 'Cancel', variant: 'cancel', onPress: () => setConfirmDelete(false) },
          { label: 'Delete', variant: 'destructive', onPress: doDelete, testID: 'ee-delete-confirm' },
        ]}
      />
      <FinancialReviewSheet tripId={id} request={financialRequest} currency={trip.currency}
        names={memberDisplayNames(trip.members)} onClose={() => setFinancialRequest(null)}
        onComplete={async result => {
          setFinancialRequest(null);
          try {
            if (result.operation !== 'void_expense') {
              await api(`/trips/${id}/expenses/${eid}`, { method: 'PATCH', body: { description: desc, category: cat, time: time || null, ...noteUpdate } });
              if (newAsset) await uploadReceipt(id, eid, newAsset);
              else if (hadReceipt && receiptRemoved) await deleteReceipt(id, eid);
            }
            showToast(result.status === 'applied' ? 'Correction applied; prior evidence retained.' : 'Correction submitted for approval.', 'success');
            router.back();
          } catch (error: any) { showToast(error.message || 'Correction saved. Reopen the expense to retry its details.', 'error'); }
        }} />
      <ConfirmModal
        visible={!!budgetWarn}
        title="Budget warning"
        message={budgetWarn || undefined}
        onRequestClose={() => setBudgetWarn(null)}
        actions={[
          { label: 'Cancel', variant: 'cancel', onPress: () => setBudgetWarn(null) },
          {
            label: 'Save anyway', variant: 'primary',
            onPress: () => { setBudgetWarn(null); save(true); },
          },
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
  receiptBtn: {
    flexDirection: 'row', gap: 8, padding: SPACING.md, borderRadius: RADIUS.md,
    borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center',
  },
  readonlyNote: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1,
  },
  currencyNotice: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1,
  },
});
