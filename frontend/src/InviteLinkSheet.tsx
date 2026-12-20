import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Share, View } from 'react-native';

import { getTripInviteLink, resetTripInviteLink, type TripInviteLink } from './api';
import { canShareSecureInvite, tripCodeShareMessage, tripInviteShareMessage } from './inviteSharing';
import type { RoleTrip } from './permissions';
import T from './T';
import { SPACING } from './theme';
import { useTheme } from './ThemeContext';
import { Button, Sheet, useToast } from './ui';

type Props = {
  trip: RoleTrip & { id: string; name: string; code: string };
  userId: string | undefined;
  isApplicationAdmin: boolean;
  canReset: boolean;
  refreshRuntimeConfig: () => Promise<{ inviteLinksEnabled: boolean }>;
  onCodeChange: (tripId: string, code: string) => void;
  onClose: () => void;
};

type Invite =
  | { status: 'loading' }
  | { status: 'ready'; link: TripInviteLink }
  | { status: 'unavailable' }
  | { status: 'error' };

export default function InviteLinkSheet({
  trip, userId, isApplicationAdmin, canReset, refreshRuntimeConfig, onCodeChange, onClose,
}: Props) {
  const { colors } = useTheme();
  const toast = useToast();
  const [invite, setInvite] = useState<Invite>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pendingAction, setPendingAction] = useState<'copy' | 'share' | 'reset' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const canGetLink = canShareSecureInvite(trip, userId, true, isApplicationAdmin);
  const tripId = trip.id;
  const link = canGetLink && invite.status === 'ready' ? invite.link : null;
  const url = link?.url;

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const config = canGetLink ? await refreshRuntimeConfig() : null;
        if (!active) return;
        if (!config?.inviteLinksEnabled) {
          setInvite({ status: 'unavailable' });
          return;
        }
        const link = await getTripInviteLink(tripId);
        if (active) {
          setInvite({ status: 'ready', link });
          if (link.code) onCodeChange(tripId, link.code);
        }
      } catch {
        if (active) setInvite({ status: 'error' });
      }
    };

    void load();
    return () => { active = false; };
  }, [attempt, canGetLink, onCodeChange, refreshRuntimeConfig, tripId]);

  const retry = () => {
    setActionError(null);
    setInvite({ status: 'loading' });
    setAttempt(current => current + 1);
  };

  const copy = async () => {
    if (!url || pendingAction) return;
    setPendingAction('copy');
    setActionError(null);
    try {
      if (await Clipboard.setStringAsync(url)) {
        onClose();
        toast.show('Link copied.', 'success');
      } else {
        setActionError('Could not copy the link. Try again.');
      }
    } catch {
      setActionError('Could not copy the link. Try again.');
    } finally {
      setPendingAction(null);
    }
  };

  const share = async () => {
    if (pendingAction) return;
    setPendingAction('share');
    setActionError(null);
    const message = url
      ? tripInviteShareMessage(trip.name, link?.code ?? trip.code, url)
      : tripCodeShareMessage(trip.name, trip.code);
    try {
      await Share.share({ message });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setActionError(url ? 'Could not share the link. Try again or copy the link.' : 'Could not share the group code. Try again.');
    } finally {
      setPendingAction(null);
    }
  };

  const reset = async () => {
    if (!canReset || !url || pendingAction) return;
    setPendingAction('reset');
    setActionError(null);
    try {
      const replacement = await resetTripInviteLink(tripId);
      if (replacement.code) onCodeChange(tripId, replacement.code);
      onClose();
      toast.show(replacement.code ? 'New group link and code ready.' : 'New group link ready.', 'success');
    } catch {
      setActionError('Could not reset the group link. Try again.');
    } finally {
      setPendingAction(null);
    }
  };

  const changeResetConfirmation = (value: boolean) => {
    setActionError(null);
    setConfirmReset(value);
  };
  const confirming = confirmReset && canReset && !!url;
  const close = () => { if (!pendingAction) onClose(); };
  const busy = pendingAction !== null;

  return (
    <Sheet visible onClose={close} title={confirming ? 'Reset group link?' : 'Group invite options'}
      closeLabel="Close group invite options" testID="trip-invite-options" trapFocus>
      <View style={{ gap: SPACING.sm }}>
        {actionError && <T variant="caption" color={colors.danger} accessibilityRole="alert">{actionError}</T>}
        {confirming ? (
          <>
            <T muted>The current link and code will stop working for this group immediately. Existing group members will keep their access.</T>
            <Button label="Reset link" variant="destructive" fullWidth loading={pendingAction === 'reset'}
              onPress={() => { void reset(); }} testID="invite-reset-confirm" />
            <Button label="Keep link" variant="ghost" fullWidth disabled={busy}
              onPress={() => changeResetConfirmation(false)} testID="invite-reset-cancel" />
          </>
        ) : (
          <>
            {invite.status === 'loading' ? (
              <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <T muted>Checking group invite…</T>
              </View>
            ) : (
              <>
                {url ? (
                  <Button label="Copy link" icon="copy" variant="secondary" fullWidth disabled={busy}
                    loading={pendingAction === 'copy'} onPress={() => { void copy(); }} testID="invite-copy-link" />
                ) : (
                  <T muted accessibilityLiveRegion="polite">
                    {invite.status === 'error' ? 'Could not load the group link.' : 'Secure invite links are unavailable.'}
                  </T>
                )}
                <Button label={url ? 'Share link' : 'Share group code'} icon="share" fullWidth disabled={busy}
                  loading={pendingAction === 'share'} onPress={() => { void share(); }}
                  testID={url ? 'invite-share-link' : 'invite-share-code'} />
                {invite.status === 'error' && (
                  <Button label="Try again" variant="secondary" fullWidth disabled={busy}
                    onPress={retry} testID="invite-retry" />
                )}
                {url && canReset && (
                  <Button label="Reset link" variant="ghost" fullWidth disabled={busy}
                    onPress={() => changeResetConfirmation(true)} testID="invite-reset-link" />
                )}
              </>
            )}
            <Button label="Cancel" variant="ghost" fullWidth disabled={busy} onPress={close} testID="invite-cancel" />
          </>
        )}
      </View>
    </Sheet>
  );
}
