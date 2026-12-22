import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { formatMoney } from './format';
import { formatIST } from './istTime';
import type { PaymentAttempt, PaymentAttemptRecipientUpdate, PaymentAttemptReviewOptions } from './payments';
import T from './T';
import PaymentProofButton from './PaymentProofButton';
import { SPACING } from './theme';
import { Button } from './ui';
import Sheet from './ui/Sheet';

type Props = {
  attempt: PaymentAttempt;
  options: PaymentAttemptReviewOptions | null;
  error: string | null;
  loading: boolean;
  busy: boolean;
  onReload: () => void;
  onUpdate: (update: PaymentAttemptRecipientUpdate) => void;
  onResolve: () => void;
  onClose: () => void;
  onFinancialReview?: () => void;
};

export default function PaymentReviewSheet({
  attempt, options, error, loading, busy, onReload, onUpdate, onResolve, onClose, onFinancialReview,
}: Props) {
  const [selection, setSelection] = useState<string | null>(null);
  const [separate, setSeparate] = useState<PaymentAttemptReviewOptions | null>(null);
  const selected = options?.candidates.find(row => row.fingerprint === selection);
  const canPost = !!options?.can_confirm;
  const matching = !!options?.matching_payment_exists;
  const money = (amount: string, currency: string) => formatMoney(Number(amount), { currency });

  return (
    <Sheet visible title="Review payment" testID="payment-review-sheet" trapFocus
      onClose={() => { if (!busy) onClose(); }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: SPACING.md }}>
        <View>
          <T variant="h4">{attempt.from_name_snapshot} pays {attempt.to_name_snapshot}</T>
          <T muted>Reported outside Splitora · {money(attempt.inr_amount, 'INR')}</T>
        </View>
        {attempt.awaiting_confirmation_at && attempt.status !== 'voided' ? (
          <PaymentProofButton tripId={attempt.trip_id} kind="attempt" sourceId={attempt.id} />
        ) : null}
        {loading && <T muted accessibilityLiveRegion="polite">Checking the current balance and recorded payments…</T>}
        {error && <T accessibilityLiveRegion="polite">{error}</T>}
        {!loading && !options && <Button label="Refresh review" variant="secondary" disabled={busy} onPress={onReload} />}
        {options && <>
          <T>{Number(options.current_payable) === 0
            ? 'This pair has no outstanding balance.'
            : `Currently payable · ${money(options.current_payable, options.currency)}`}</T>
          {options.candidates.length > 0 && <>
            <T variant="label">Recorded payments</T>
            <T muted>Select an entry only after checking that it is the same transfer.</T>
            {options.candidates.map(candidate => {
              const chosen = candidate.fingerprint === selection;
              return <Button key={candidate.id}
                label={`${chosen ? 'Selected · ' : ''}${money(candidate.amount, candidate.currency)} · ${candidate.created_at ? formatIST(candidate.created_at) : 'Date unavailable'}`}
                variant={chosen ? 'primary' : 'secondary'} disabled={busy || loading}
                onPress={() => { setSelection(candidate.fingerprint); setSeparate(null); }}
                testID={`payment-review-candidate-${candidate.id}`} />;
            })}
            <Button label="Link recorded payment" disabled={!selected || busy || loading}
              testID="payment-review-link" onPress={() => {
                if (selected) onUpdate({ action: 'link_existing_payment',
                  payment_id: selected.id, payment_fingerprint: selected.fingerprint });
              }} />
          </>}
          {matching && options.candidates.length === 0 &&
            <T muted>Matching ledger payments are already linked to other reports. Check the transfer before resolving this report.</T>}
          {canPost && matching && separate !== options && <Button label="This was a separate transfer" variant="secondary"
            disabled={busy || loading} testID="payment-review-separate" onPress={() => { setSelection(null); setSeparate(options); }} />}
          {canPost && (!matching || separate === options) && <>
            <T muted>Amount to record · {formatMoney(
              Math.min(Number(attempt.source_amount), Number(options.current_payable)), { currency: options.currency },
            )}{matching ? ' · Confirm only after verifying a separate transfer.' : ''}</T>
            <Button label="Confirm received" variant={matching ? 'secondary' : 'primary'} loading={busy} disabled={busy || loading}
              testID="payment-review-confirm" onPress={() => onUpdate(matching
                ? { action: 'confirm_received', confirm_separate_transfer: true } : { action: 'confirm_received' })} />
          </>}
        </>}
        {onFinancialReview && <Button label="Open Financial review" variant="secondary" disabled={busy} onPress={onFinancialReview} />}
        <Button label="Close review" variant="ghost" disabled={busy} onPress={onResolve} testID="payment-review-close" />
      </ScrollView>
    </Sheet>
  );
}
