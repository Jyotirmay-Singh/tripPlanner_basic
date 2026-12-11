/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { Linking, Platform } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockPush = jest.fn();
let mockCommunityReviewRequired = false;
jest.mock('../CommunityProvider', () => ({ useCommunity: () => ({
  state: { review_required: mockCommunityReviewRequired },
}) }));
const mockToggle = jest.fn();
const mockConfirmAndSignOut = jest.fn();
const mockSelectionAsync = jest.fn().mockResolvedValue(undefined);
const mockRefreshUserProfile = jest.fn().mockResolvedValue(undefined);
const mockSetStringAsync = jest.fn().mockResolvedValue(true);
const mockToastShow = jest.fn();
const originalPlatformOS = Platform.OS;
let mockUser: any = {
  id: 'u1', name: 'Ada Traveller', email: 'ada@example.com', upi_id: 'ada@okbank',
  mobile_number: '+919876543210', mobile_country_code: 'IN',
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate, push: mockPush }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    const R = require('react');
    R.useEffect(callback, [callback]);
  },
}));
jest.mock('expo-haptics', () => ({ __esModule: true, selectionAsync: mockSelectionAsync }));
jest.mock('expo-clipboard', () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));
jest.mock('../api', () => ({ api: jest.fn() }));
jest.mock('../AuthContext', () => ({
  useAuth: () => ({ user: mockUser, refreshUserProfile: mockRefreshUserProfile }),
}));
jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    mode: 'light',
    toggle: mockToggle,
    colors: new Proxy({}, { get: () => '#123456' }),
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
    Icon: stub('Icon'),
    IconButton: stub('IconButton'),
    useToast: () => ({ show: mockToastShow }),
  };
});

import Profile from '../../app/(tabs)/profile';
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

  it('shows initials without a redundant person icon when a name is available', () => {
    const root = render(<ProfileAvatarButton />);
    expect(root.findAllByType('T' as any).map((node: any) => node.props.children)).toContain('AT');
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

  it('opens the account deletion review from Profile and keeps the policy and support links', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    let tree!: ReturnType<typeof TestRenderer.create>;
    await act(async () => { tree = TestRenderer.create(<Profile />); });
    const { root } = tree;
    const byTestId = (id: string) => root.findAll((node) => node.props.testID === id)[0];
    expect(byTestId('legal-account-deletion')).toBeUndefined();
    const requestDeletion = byTestId('profile-request-account-deletion');
    expect(requestDeletion.props.accessibilityLabel).toBe('Request account deletion');
    act(() => requestDeletion.props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/delete-account');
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
