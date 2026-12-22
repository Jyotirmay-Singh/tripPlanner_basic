import React, { useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import {
  confirmAdminGroupDeletion,
  previewAdminGroupDeletion,
  revealAdminJoiningCode,
  retryAdminGroupDeletion,
  type AdminTripSummary,
  type GroupDeletionReview,
} from './api';
import T from './T';
import { useTheme } from './ThemeContext';
import { SPACING } from './theme';
import { Button, Input, Sheet } from './ui';

export default function AdminGroupActions({ group, onClose, onChanged }: {
  group: AdminTripSummary;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { colors } = useTheme();
  const [code, setCode] = useState<string>();
  const [action, setAction] = useState<'code' | 'review' | 'remove'>();
  const [review, setReview] = useState<GroupDeletionReview>();
  const [reason, setReason] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const codeRequest = useRef<AbortController>(null);
  const deleting = review?.status === 'deleting' || group.status === 'deleting';

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        codeRequest.current?.abort();
        setCode(undefined);
      }
    });
    return () => {
      codeRequest.current?.abort();
      subscription.remove();
    };
  }, []);

  async function reveal() {
    if (code) {
      setCode(undefined);
      return;
    }
    const request = new AbortController();
    codeRequest.current = request;
    setAction('code');
    setError('');
    try {
      const result = await revealAdminJoiningCode(group.id, request.signal);
      if (!request.signal.aborted) setCode(result.code);
    } catch (err) {
      if (!request.signal.aborted) setError((err as Error).message);
    } finally {
      setAction(undefined);
    }
  }

  async function reviewDeletion() {
    setCode(undefined);
    setAction('review');
    setError('');
    setName('');
    try {
      const result = await previewAdminGroupDeletion(group.id);
      if (result.status === 'deleted') onChanged();
      else setReview(result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAction(undefined);
    }
  }

  async function remove() {
    if (!deleting && (review?.status !== 'ready' || name !== review.group_name || !reason.trim())) return;
    setAction('remove');
    setError('');
    try {
      if (deleting) await retryAdminGroupDeletion(group.id);
      else if (review?.status === 'ready') {
        await confirmAdminGroupDeletion(group.id, { review_id: review.review_id, group_name: name, reason: reason.trim() });
      }
      onChanged();
    } catch (err) {
      setError((err as Error).message);
      // A lost response may follow a successful claim. Read its current state before another attempt.
      setName('');
      try {
        const current = await previewAdminGroupDeletion(group.id);
        if (current.status === 'deleted') onChanged();
        else setReview(current);
      } catch {
        setReview(undefined);
      }
    } finally {
      setAction(undefined);
    }
  }

  return (
    <Sheet visible title={review?.group_name ?? group.name} onClose={onClose} closeLabel="Close group controls"
      testID="admin-group-actions" trapFocus restrainedMotion>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {error ? <T accessibilityRole="alert" color={colors.danger}>{error}</T> : null}
        {!deleting && !review ? (
          <>
            {code ? <T variant="h3" selectable testID="admin-joining-code">{code}</T> : null}
            <Button label={code ? 'Hide joining code' : 'Reveal joining code'} icon="key"
              variant="secondary" onPress={reveal} disabled={!!action} loading={action === 'code'} />
            <Button label="Review deletion" icon="trash" variant="secondary"
              onPress={reviewDeletion} disabled={!!action} loading={action === 'review'} />
          </>
        ) : null}
        {review?.status === 'blocked' ? (
          <>
            <T variant="h4">Deletion blocked</T>
            <T>{review.message}</T>
            <Button label="Check again" variant="secondary" onPress={reviewDeletion} loading={action === 'review'} />
            <Button label="Back to group controls" variant="ghost" onPress={() => setReview(undefined)} />
          </>
        ) : null}
        {review?.status === 'ready' ? (
          <>
            <T variant="h4">Permanently delete this group?</T>
            <T>
              This removes the group’s expenses, payment records, images, and chat for all members.
              Outstanding balances and pending payments are included.
            </T>
            <T muted variant="caption">
              {group.member_count} people · {group.expense_count} expenses · {group.receipt_count} receipt images · {group.payment_proof_count} payment proofs
            </T>
            <Input label="Reason for deletion" value={reason} onChangeText={setReason} maxLength={400} />
            <Input label="Type the group name to confirm" value={name} onChangeText={setName}
              autoCapitalize="none" autoCorrect={false} />
            <Button label="Delete permanently" icon="trash" variant="destructive" onPress={remove}
              disabled={!!action || name !== review.group_name || !reason.trim()} loading={action === 'remove'} />
            <Button label="Cancel review" variant="ghost" onPress={() => setReview(undefined)} disabled={!!action} />
          </>
        ) : null}
        {deleting ? (
          <View style={styles.content}>
            <T>Deletion started. Finish removing this group and its files.</T>
            <Button label="Resume deletion" icon="refresh" onPress={remove} loading={action === 'remove'} />
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: SPACING.md, paddingBottom: SPACING.md },
});
