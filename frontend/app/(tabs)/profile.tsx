import React, { useCallback } from 'react';
import { Platform, Pressable, View, StyleSheet, Switch } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useAuth } from '../../src/AuthContext';
import { useTheme } from '../../src/ThemeContext';
import { useLogout } from '../../src/useLogout';
import { initials } from '../../src/initials';
import { SPACING, RADIUS } from '../../src/theme';
import T from '../../src/T';
import TabPageHeader from '../../src/TabPageHeader';
import { TabScreen, Card, Icon, IconButton, useToast } from '../../src/ui';
import NotificationSettingsRow from '../../src/NotificationSettingsRow';
import UnverifiedBanner from '../../src/UnverifiedBanner';
import { mobileProfileHref, upiProfileHref } from '../../src/inviteNavigation';
import { formatMobileForDisplay } from '../../src/mobileNumber';
import LegalLinks from '../../src/LegalLinks';
import { useCommunity } from '../../src/CommunityProvider';

export default function Profile() {
  const { user, refreshUserProfile, sessionMode, offlineStorageError } = useAuth();
  const { state: communityState } = useCommunity();
  const offline = sessionMode === 'offline';
  const { colors, mode, toggle } = useTheme();
  const { confirmAndSignOut } = useLogout();
  const { show: showToast } = useToast();
  const router = useRouter();

  useFocusEffect(useCallback(() => {
    void refreshUserProfile().catch(() => {});
  }, [refreshUserProfile]));

  const copyUpiId = useCallback(async () => {
    if (!user?.upi_id) return;
    try {
      const copied = await Clipboard.setStringAsync(user.upi_id);
      if (!copied) {
        showToast('Could not copy UPI ID. Try again.', 'error');
        return;
      }
      showToast('UPI ID copied', 'success');
    } catch {
      showToast('Could not copy UPI ID. Try again.', 'error');
    }
  }, [showToast, user?.upi_id]);

  return (
    <TabScreen>
      <TabPageHeader title="Profile" />

      {offline || offlineStorageError ? (
        <Card testID="profile-offline-notice">
          <T muted>{offline
            ? 'Offline session. Account settings and payment details need a connection.'
            : offlineStorageError}</T>
        </Card>
      ) : null}

      <Card style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
          <T color={colors.primaryText} variant="h2">{initials(user?.name) || '?'}</T>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="h3" numberOfLines={1}>{user?.name}</T>
          <T muted variant="caption" numberOfLines={1}>{user?.email}</T>
        </View>
      </Card>

      <UnverifiedBanner dismissible={false} />

      <Card style={styles.row}>
        <Icon name={mode === 'dark' ? 'moon' : 'sun'} size={20} color={colors.primary} />
        <T style={{ flex: 1 }}>Dark mode</T>
        <Switch
          testID="toggle-dark-mode"
          value={mode === 'dark'}
          onValueChange={toggle}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.surface}
        />
      </Card>

      <Card
        onPress={offline ? undefined : () => router.push('/change-password')}
        testID="profile-change-password"
        accessibilityLabel="Change password"
        style={styles.row}
      >
        <Icon name="lock" size={20} color={colors.primary} />
        <T style={{ flex: 1 }}>Change password</T>
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      </Card>

      <Card
        onPress={offline ? undefined : () => router.push(mobileProfileHref())}
        testID="profile-mobile-number"
        accessibilityLabel={`Mobile number, ${
          offline ? 'connect to view'
            : user?.mobile_number ? formatMobileForDisplay(user.mobile_number) : 'not set'
        }`}
        style={styles.row}
      >
        <Icon name="phone" size={20} color={colors.primary} />
        <View style={styles.paymentCopy}>
          <T variant="h4">Mobile number</T>
          <T muted variant="caption" numberOfLines={1} testID="profile-mobile-value">
            {offline ? 'Connect to view' : user?.mobile_number
              ? formatMobileForDisplay(user.mobile_number)
              : 'Add mobile number'}
          </T>
        </View>
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      </Card>

      <Card padding="none" style={styles.paymentRow}>
        <Pressable
          onPress={() => router.push(upiProfileHref())}
          disabled={offline}
          testID="profile-payment-details"
          accessibilityRole="button"
          accessibilityLabel={`Payment details, ${offline ? 'connect to view' : user?.upi_id || 'UPI ID not set'}`}
          style={({ pressed, focused }: any) => [
            styles.paymentLink,
            pressed && styles.pressed,
            focused && Platform.OS === 'web' && {
              outlineWidth: 2,
              outlineColor: colors.primary,
              outlineStyle: 'solid',
              outlineOffset: 2,
            } as any,
          ]}
        >
          <Icon name="wallet" size={20} color={colors.primary} />
          <View style={styles.paymentCopy}>
            <T variant="h4">Payment details</T>
            <T muted variant="caption" numberOfLines={1} testID="profile-upi-value">
              {offline ? 'Connect to view' : user?.upi_id || 'UPI ID not set'}
            </T>
          </View>
          <Icon name="chevron-right" size={18} color={colors.textMuted} />
        </Pressable>
        {!offline && user?.upi_id ? (
          <IconButton
            name="copy"
            onPress={copyUpiId}
            accessibilityLabel="Copy UPI ID"
            testID="profile-copy-upi"
            touchSize={44}
            color={colors.primary}
            style={styles.copyButton}
          />
        ) : null}
      </Card>

      <NotificationSettingsRow />
      {communityState?.review_required === true ? <Card
        onPress={offline ? undefined : () => router.push('/community-settings')}
        style={styles.row} testID="profile-community-safety" accessibilityLabel="Community safety">
        <Icon name="shield" size={20} color={colors.primary} /><T>Community safety</T>
      </Card> : null}
      {user?.is_super_admin ? <Card onPress={() => router.push('/moderation')} style={styles.row}
        testID="profile-moderation" accessibilityLabel="Moderation queue">
        <Icon name="shield-check" size={20} color={colors.primary} /><T>Moderation queue</T>
      </Card> : null}
      <LegalLinks showAccountDeletion={false} />

      <Card
        onPress={offline ? undefined : () => router.push('/delete-account' as Href)}
        testID="profile-delete-account"
        accessibilityLabel="Delete account"
        style={styles.row}
      >
        <Icon name="trash" size={20} color={colors.danger} />
        <View style={styles.paymentCopy}>
          <T color={colors.danger} style={{ fontWeight: '700' }}>Delete account</T>
          <T muted variant="caption">Review groups and permanently remove your login</T>
        </View>
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      </Card>

      <Card onPress={confirmAndSignOut} testID="profile-logout" accessibilityLabel="Sign out" style={styles.row}>
        <Icon name="logout" size={20} color={colors.danger} />
        <T color={colors.danger} style={{ flex: 1, fontWeight: '700' }}>Sign out</T>
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      </Card>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, borderRadius: RADIUS.lg },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  paymentCopy: { flex: 1, minWidth: 0 },
  paymentRow: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.lg },
  paymentLink: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
  },
  pressed: { opacity: 0.85 },
  copyButton: { marginRight: SPACING.xs },
});
