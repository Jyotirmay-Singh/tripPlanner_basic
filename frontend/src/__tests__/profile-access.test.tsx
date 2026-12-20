/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { Linking, Platform, StyleSheet } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissAll = jest.fn();
let mockCommunityReviewRequired = false;
jest.mock('../CommunityProvider', () => ({ useCommunity: () => ({
  state: { review_required: mockCommunityReviewRequired },
}) }));
const mockToggle = jest.fn();
const mockConfirmAndSignOut = jest.fn();
const mockFinalizeAccountDeletion = jest.fn();
const mockSelectionAsync = jest.fn().mockResolvedValue(undefined);
const mockRefreshUserProfile = jest.fn().mockResolvedValue(undefined);
const mockSetStringAsync = jest.fn().mockResolvedValue(true);
const mockToastShow = jest.fn();
const originalPlatformOS = Platform.OS;
const mockDangerColor = '#E05D3D';
let mockSessionMode = 'online';
let mockUser: any = {
  id: 'u1', name: 'Ada Traveller', email: 'ada@example.com', upi_id: 'ada@okbank',
  mobile_number: '+919876543210', mobile_country_code: 'IN',
};

jest.mock('expo-router', () => ({
  useRouter: () => ({
    navigate: mockNavigate, push: mockPush, replace: mockReplace,
    canDismiss: () => true, dismissAll: mockDismissAll,
  }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    const R = require('react');
    R.useEffect(callback, [callback]);
  },
}));
jest.mock('expo-haptics', () => ({ __esModule: true, selectionAsync: mockSelectionAsync }));
jest.mock('expo-clipboard', () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));
jest.mock('../tokenStorage', () => ({ getStoredToken: jest.fn(), setStoredToken: jest.fn() }));
jest.mock('../api', () => ({
  ApiError: jest.requireActual('../api').ApiError,
  api: jest.fn(),
  deleteAccount: jest.fn(),
  getAccountDeletionImpact: jest.fn(),
}));
jest.mock('../AuthContext', () => ({
  useAuth: () => ({
    user: mockUser, refreshUserProfile: mockRefreshUserProfile, sessionMode: mockSessionMode,
    finalizeAccountDeletion: mockFinalizeAccountDeletion,
  }),
}));
jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    mode: 'light',
    toggle: mockToggle,
    colors: new Proxy({}, { get: (_target, key) => key === 'danger' ? mockDangerColor : '#123456' }),
  }),
}));
jest.mock('../useLogout', () => ({
  useLogout: () => ({ confirmAndSignOut: mockConfirmAndSignOut }),
}));
jest.mock('../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../TabPageHeader', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('TabPageHeader', props) };
});
jest.mock('../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return {
    Screen: stub('Screen'),
    TabScreen: stub('Screen'),
    Card: stub('Card'),
    Button: stub('Button'),
    Sheet: stub('Sheet'),
    Input: stub('Input'),
    Icon: stub('Icon'),
    IconButton: stub('IconButton'),
    useToast: () => ({ show: mockToastShow }),
  };
});

import Profile from '../../app/(tabs)/profile';
import {
  ApiError, deleteAccount, getAccountDeletionImpact, type AccountDeletionImpact, type TripDeletionImpact,
} from '../api';
import LegalLinks from '../LegalLinks';
import ProfileAvatarButton from '../ProfileAvatarButton';
import { SUPPORT_EMAIL } from '../communitySafety';

function render(element: React.ReactElement) {
  let renderer: any;
  act(() => { renderer = TestRenderer.create(element); });
  return renderer!.root;
}

describe('Profile access after removing its visible tab', () => {
  it('links to guardian and review settings when community review is enabled', () => {
    expect(render(<Profile />).findAllByProps({ testID: 'profile-community-safety' })).toHaveLength(0);
    mockCommunityReviewRequired = true;
    const root = render(<Profile />);
    act(() => { root.findByProps({ testID: 'profile-community-safety' }).props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/community-settings');
  });

  it('omits the Moderation queue card for the application super-admin', () => {
    mockUser = { ...mockUser, is_super_admin: true };
    const root = render(<Profile />);
    expect(root.findAllByProps({ accessibilityLabel: 'Moderation queue' })).toHaveLength(0);
  });

  beforeEach(() => {
    mockRefreshUserProfile.mockResolvedValue(undefined);
    mockSetStringAsync.mockResolvedValue(true);
  });

  afterEach(() => {
    mockCommunityReviewRequired = false;
    jest.clearAllMocks();
    mockUser = {
      id: 'u1', name: 'Ada Traveller', email: 'ada@example.com', upi_id: 'ada@okbank',
      mobile_number: '+919876543210', mobile_country_code: 'IN',
    };
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOS });
  });

  it('opens the hidden Profile route from the header avatar', () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const button = render(<ProfileAvatarButton />).findByProps({ testID: 'header-profile-avatar' });

    act(() => { button.props.onPress(); });

    expect(mockNavigate).toHaveBeenCalledWith('/(tabs)/profile');
    expect(button.props.accessibilityLabel).toBe('Open profile for Ada Traveller');
  });

  it('fits both header initials on one centered line', () => {
    mockUser = { ...mockUser, name: 'Test Account' };
    const root = render(<ProfileAvatarButton />);
    const label = root.findByType('T' as any);
    expect(label.props).toMatchObject({
      children: 'TA',
      numberOfLines: 1,
      adjustsFontSizeToFit: true,
    });
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({
      alignSelf: 'stretch',
      textAlign: 'center',
    });
    expect(root.findAllByType('Icon' as any)).toHaveLength(0);
  });

  it('preserves theme, password, and sign-out controls on Profile', () => {
    const root = render(<Profile />);

    expect(root.findByProps({ testID: 'profile-notification-settings' })).toBeDefined();

    act(() => { root.findByProps({ testID: 'toggle-dark-mode' }).props.onValueChange(true); });
    act(() => { root.findByProps({ testID: 'profile-change-password' }).props.onPress(); });
    act(() => { root.findByProps({ testID: 'profile-mobile-number' }).props.onPress(); });
    act(() => { root.findByProps({ testID: 'profile-payment-details' }).props.onPress(); });
    act(() => { root.findByProps({ testID: 'profile-logout' }).props.onPress(); });

    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/change-password');
    expect(root.findAllByProps({ testID: 'profile-reset-password-email' })).toHaveLength(0);
    expect(mockPush).toHaveBeenCalledWith('/set-mobile?mode=profile');
    expect(mockPush).toHaveBeenCalledWith('/set-upi?mode=profile');
    expect(root.findByProps({ testID: 'profile-mobile-value' }).props.children)
      .toBe('+91 98765 43210');
    expect(root.findByProps({ testID: 'profile-upi-value' }).props.children).toBe('ada@okbank');
    expect(mockConfirmAndSignOut).toHaveBeenCalledTimes(1);
  });

  it('opens the red Delete Account action over Profile and keeps the policy and support links', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    let tree!: ReturnType<typeof TestRenderer.create>;
    await act(async () => { tree = TestRenderer.create(<Profile />); });
    const { root } = tree;
    const byTestId = (id: string) => root.findAll((node) => node.props.testID === id)[0];
    expect(byTestId('legal-account-deletion')).toBeUndefined();
    const requestDeletion = byTestId('profile-delete-account');
    expect(requestDeletion.props.accessibilityLabel).toBe('Delete Account');
    expect(requestDeletion.findByType('T' as any).props.color).toBe(mockDangerColor);
    act(() => requestDeletion.props.onPress());
    expect(byTestId('profile-delete-account-dialog')).toBeDefined();
    expect(mockPush).not.toHaveBeenCalled();
    expect(byTestId('profile-community-safety')).toBeUndefined();
    expect(byTestId('legal-privacy')).toBeDefined();
    expect(byTestId('legal-terms')).toBeDefined();
    expect(root.findAll((node) => node.props.accessibilityRole === 'link'
      && node.props.accessibilityLabel === `Contact ${SUPPORT_EMAIL}`)).not.toHaveLength(0);
    act(() => tree.unmount());
  });

  it('offers only Privacy, Terms, and Support in the shared legal footer', () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const root = render(<LegalLinks />);
    expect(root.findAllByProps({ testID: 'legal-account-deletion' })).toHaveLength(0);
    act(() => {
      root.findByProps({ testID: 'legal-privacy' }).props.onPress();
      root.findByProps({ testID: 'legal-terms' }).props.onPress();
      root.findByProps({ accessibilityRole: 'link', accessibilityLabel: `Contact ${SUPPORT_EMAIL}` }).props.onPress();
    });
    expect(mockPush.mock.calls).toEqual([['/privacy'], ['/terms']]);
    expect(openURL).toHaveBeenCalledWith(`mailto:${SUPPORT_EMAIL}`);
    openURL.mockRestore();
  });

  it('shows the payment-details empty state without prompting automatically', () => {
    mockUser = { ...mockUser, upi_id: null, mobile_number: null, mobile_country_code: null };
    const root = render(<Profile />);

    expect(root.findByProps({ testID: 'profile-upi-value' }).props.children)
      .toBe('UPI ID not set');
    expect(root.findByProps({ testID: 'profile-payment-details' }).props.accessibilityLabel)
      .toBe('Payment details, UPI ID not set');
    expect(root.findAllByProps({ testID: 'profile-copy-upi' })).toHaveLength(0);
    expect(root.findByProps({ testID: 'profile-mobile-value' }).props.children)
      .toBe('Add mobile number');
    expect(root.findByProps({ testID: 'profile-mobile-number' }).props.accessibilityLabel)
      .toBe('Mobile number, not set');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('refreshes the authenticated profile when Profile gains focus', () => {
    render(<Profile />);

    expect(mockRefreshUserProfile).toHaveBeenCalledTimes(1);
  });

  it('offers email verification from Profile for an unverified account', () => {
    mockUser = { ...mockUser, email_verified: false };
    const root = render(<Profile />);

    expect(root.findByProps({ testID: 'unverified-resend' }).props.label).toBe('Send verification email');
    expect(root.findAllByProps({ testID: 'unverified-dismiss' })).toHaveLength(0);
  });

  it('shows no verification prompt or status for an already verified account', () => {
    mockUser = { ...mockUser, email_verified: true };
    const root = render(<Profile />);

    expect(root.findAllByProps({ testID: 'unverified-banner' })).toHaveLength(0);
  });

  it('copies the UPI ID without navigating and confirms only after clipboard success', async () => {
    const root = render(<Profile />);
    const copy = root.findByProps({ testID: 'profile-copy-upi' });

    expect(copy.props.accessibilityLabel).toBe('Copy UPI ID');
    expect(copy.props.touchSize).toBe(44);
    await act(async () => { await copy.props.onPress(); });

    expect(mockSetStringAsync).toHaveBeenCalledWith('ada@okbank');
    expect(mockToastShow).toHaveBeenCalledWith('UPI ID copied', 'success');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('shows a retryable error without a false success when clipboard copying fails', async () => {
    mockSetStringAsync.mockRejectedValueOnce(new Error('clipboard unavailable'));
    const root = render(<Profile />);

    await act(async () => {
      await root.findByProps({ testID: 'profile-copy-upi' }).props.onPress();
    });

    expect(mockToastShow).toHaveBeenCalledWith('Could not copy UPI ID. Try again.', 'error');
    expect(mockToastShow).not.toHaveBeenCalledWith('UPI ID copied', 'success');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('treats a resolved false clipboard result as a retryable failure', async () => {
    mockSetStringAsync.mockResolvedValueOnce(false);
    const root = render(<Profile />);

    await act(async () => {
      await root.findByProps({ testID: 'profile-copy-upi' }).props.onPress();
    });

    expect(mockToastShow).toHaveBeenCalledWith('Could not copy UPI ID. Try again.', 'error');
    expect(mockToastShow).not.toHaveBeenCalledWith('UPI ID copied', 'success');
  });
});

const mockGetDeletionImpact = jest.mocked(getAccountDeletionImpact);
const mockDeleteAccount = jest.mocked(deleteAccount);

function deletionImpact(overrides: Partial<AccountDeletionImpact> = {}): AccountDeletionImpact {
  return {
    account_deletion_allowed: true,
    blockers: [],
    trips: [],
    defaults: { trip_action: 'keep' },
    privacy: { deleted: [], retained: [] },
    ...overrides,
  };
}

function unsettledGroup(id: string, name: string): TripDeletionImpact {
  return {
    trip_id: id,
    trip_name: name,
    settled: false,
    currency: 'INR',
    identity: { type: 'individual', member_id: 'm1', member_name: 'Ada Traveller' },
    position: '-50',
    family_position: null,
    unsettled_family_members: [],
    leave_eligible: false,
    dissolve_family_eligible: false,
    requires_family_dissolution: false,
    available_actions: ['keep'],
    default_action: 'keep',
    active_payment_blocker: false,
    ownership: { is_owner: false, transfer_required: false, successor: null, requires_trip_deletion: false },
    blockers: [],
  };
}

describe('Deleting an account from Profile', () => {
  const confirmation = 'profile-deletion-confirmation';
  const submit = 'profile-deletion-submit';
  const cancel = 'profile-deletion-cancel';
  const acknowledge = 'profile-deletion-acknowledge';
  const errorMessage = 'profile-deletion-error';
  const dialog = 'profile-delete-account-dialog';
  const row = 'profile-delete-account';

  beforeEach(() => {
    mockGetDeletionImpact.mockReset().mockResolvedValue(deletionImpact());
    mockDeleteAccount.mockReset().mockResolvedValue({ ok: true, kept_trip_ids: [], departed_trip_ids: [] });
    mockFinalizeAccountDeletion.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    mockSessionMode = 'online';
    jest.clearAllMocks();
  });

  function openDialog(): ReactTestInstance {
    const root = render(<Profile />);
    act(() => byTestId(root, row).props.onPress());
    return root;
  }

  function byTestId(root: ReactTestInstance, id: string) {
    return root.find((node) => node.props.testID === id);
  }

  function typeConfirmation(root: ReactTestInstance, value = 'delete') {
    act(() => byTestId(root, confirmation).props.onChangeText(value));
  }

  async function pressSubmit(root: ReactTestInstance) {
    await act(async () => { byTestId(root, submit).props.onPress(); });
  }

  function visibleCopy(root: ReactTestInstance): string {
    return root.findAll((node) => node.type === 'T').map(({ props }) => (
      Array.isArray(props.children) ? props.children.join('') : props.children
    )).join(' ');
  }

  it('requires the whole word and an explicit press, and clears confirmation on Cancel', async () => {
    const root = openDialog();
    typeConfirmation(root, 'deleted');
    expect(byTestId(root, submit).props.disabled).toBe(true);
    await pressSubmit(root);
    typeConfirmation(root, 'delete');
    expect(mockGetDeletionImpact).not.toHaveBeenCalled();
    expect(mockDeleteAccount).not.toHaveBeenCalled();

    act(() => byTestId(root, cancel).props.onPress());
    expect(root.findAll((node) => node.props.testID === dialog)).toHaveLength(0);
    act(() => byTestId(root, row).props.onPress());
    expect(byTestId(root, confirmation).props.value).toBe('');
  });

  it('accepts mixed case and spaces, guards duplicate taps, and cleans up after deletion', async () => {
    let resolveImpact!: (impact: AccountDeletionImpact) => void;
    mockGetDeletionImpact.mockReturnValueOnce(new Promise((resolve) => { resolveImpact = resolve; }));
    const root = openDialog();
    typeConfirmation(root, ' DeLeTe ');

    const press = byTestId(root, submit).props.onPress;
    act(() => { press(); press(); });
    expect(mockGetDeletionImpact).toHaveBeenCalledTimes(1);
    expect(mockDeleteAccount).not.toHaveBeenCalled();
    expect(mockFinalizeAccountDeletion).not.toHaveBeenCalled();
    expect(byTestId(root, submit).props.loading).toBe(true);
    expect(byTestId(root, cancel).props.disabled).toBe(true);

    await act(async () => { resolveImpact(deletionImpact()); });
    expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
    expect(mockDeleteAccount).toHaveBeenCalledWith({
      confirmation: 'DELETE', acknowledge_unsettled: false, trip_actions: [],
    });
    expect(mockFinalizeAccountDeletion).toHaveBeenCalledTimes(1);
    expect(mockDismissAll).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('requires a fresh acknowledgment when the unsettled groups change', async () => {
    const initial = deletionImpact({ trips: [unsettledGroup('goa', 'Goa')] });
    const changed = deletionImpact({ trips: [unsettledGroup('kerala', 'Kerala')] });
    mockGetDeletionImpact.mockResolvedValueOnce(initial).mockResolvedValue(changed);
    const root = openDialog();
    typeConfirmation(root);
    await pressSubmit(root);

    expect(visibleCopy(root)).toContain('Balances may remain in Goa.');
    expect(byTestId(root, submit).props.disabled).toBe(true);
    expect(mockDeleteAccount).not.toHaveBeenCalled();
    act(() => byTestId(root, acknowledge).props.onPress());
    await pressSubmit(root);

    expect(visibleCopy(root)).toContain('Balances may remain in Kerala.');
    expect(byTestId(root, acknowledge).props.accessibilityState.checked).toBe(false);
    expect(mockDeleteAccount).not.toHaveBeenCalled();
    act(() => byTestId(root, acknowledge).props.onPress());
    await pressSubmit(root);

    expect(mockGetDeletionImpact).toHaveBeenCalledTimes(3);
    expect(mockDeleteAccount).toHaveBeenCalledWith({
      confirmation: 'DELETE', acknowledge_unsettled: true, trip_actions: [],
    });
  });

  it.each([
    ['active_payment_attempt', 'Resolve active UPI payment in Goa first.', 'Open Settle up to resolve it.'],
    ['owner_trip_requires_deletion', 'Delete Goa before deleting this account.', 'link another member who can take ownership.'],
    ['reviewed_departure_required', 'Use Financial review to leave Goa.', 'Choose Review leaving this group.'],
    ['eligibility_changed', 'Repair linked identity in Goa before deleting this account.', 'Ask the group owner or Support to fix your member link.'],
    ['super_admin_account_protected', 'The fixed application super-admin account cannot be deleted.', 'This account is protected from deletion.'],
  ])('shows a next step or explanation for %s', async (code, message, guidance) => {
    mockGetDeletionImpact.mockResolvedValueOnce(deletionImpact({
      account_deletion_allowed: false,
      blockers: [{ code, message, resolution: 'none', actions: ['delete_account'] }],
    }));
    const root = openDialog();
    typeConfirmation(root);
    await pressSubmit(root);

    expect(visibleCopy(root)).toContain(guidance);
    expect(mockDeleteAccount).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    if (code === 'super_admin_account_protected') {
      expect(root.findAll((node) => node.props.testID === submit)).toHaveLength(0);
    } else {
      expect(visibleCopy(root)).toContain(message);
    }
  });

  it('refreshes a write conflict and shows the new reason without resubmitting', async () => {
    mockDeleteAccount.mockRejectedValueOnce(new ApiError('Resolve active UPI payments first.', {
      code: 'http', status: 409, detailCode: 'active_payment_attempt',
    }));
    mockGetDeletionImpact.mockResolvedValueOnce(deletionImpact()).mockResolvedValueOnce(deletionImpact({
      account_deletion_allowed: false,
      blockers: [{
        code: 'active_payment_attempt', message: 'Resolve active UPI payment in Goa first.',
        resolution: 'resolve_payment', actions: ['delete_account'],
      }],
    }));
    const root = openDialog();
    typeConfirmation(root);
    await pressSubmit(root);

    expect(mockGetDeletionImpact).toHaveBeenCalledTimes(2);
    expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
    expect(visibleCopy(root)).toContain('Resolve active UPI payment in Goa first.');
    expect(mockFinalizeAccountDeletion).not.toHaveBeenCalled();
  });

  it('shows connection guidance and keeps a failed eligibility check retryable', async () => {
    mockGetDeletionImpact.mockRejectedValueOnce(new ApiError('Disconnected', { code: 'network' }));
    const root = openDialog();
    typeConfirmation(root);
    await pressSubmit(root);

    expect(byTestId(root, errorMessage).props.children)
      .toBe('We couldn’t check your account. Check your connection and try again.');
    expect(mockDeleteAccount).not.toHaveBeenCalled();
    await pressSubmit(root);
    expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
  });

  it('explains that a connection is required in an offline session', async () => {
    mockSessionMode = 'offline';
    const root = openDialog();
    typeConfirmation(root);
    expect(visibleCopy(root)).toContain('Reconnect to the internet to delete your account.');
    expect(byTestId(root, submit).props.disabled).toBe(true);
    await pressSubmit(root);
    expect(mockGetDeletionImpact).not.toHaveBeenCalled();
  });

  it('explains service unavailability without clearing the session', async () => {
    mockDeleteAccount.mockRejectedValueOnce(new ApiError('Transactions required', {
      code: 'http', status: 503, detailCode: 'transactions_unavailable',
    }));
    const root = openDialog();
    typeConfirmation(root);
    await pressSubmit(root);

    expect(visibleCopy(root)).toContain('Account deletion is temporarily unavailable. Try again later or contact Support.');
    expect(mockFinalizeAccountDeletion).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('returns to sign-in when local cleanup needs a retry after successful deletion', async () => {
    mockFinalizeAccountDeletion.mockRejectedValueOnce(new Error('Storage unavailable'));
    const root = openDialog();
    typeConfirmation(root);
    await pressSubmit(root);

    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
    expect(root.findAll((node) => node.props.testID === errorMessage)).toHaveLength(0);
  });
});
