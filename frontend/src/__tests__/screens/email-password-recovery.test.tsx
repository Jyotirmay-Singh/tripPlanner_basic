/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { Platform } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

const mockBack = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockApi = jest.fn();
const mockToast = jest.fn();
const mockAuth: any = { user: null, emailFeaturesEnabled: true, sessionMode: 'online' };

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
}));
jest.mock('../../api', () => ({ api: (...args: any[]) => mockApi(...args) }));
jest.mock('../../AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return {
    AuthShell: stub('AuthShell'), FormScreen: stub('FormScreen'), Card: stub('Card'),
    Input: stub('Input'), Button: stub('Button'), useToast: () => ({ show: mockToast }),
  };
});

import ChangePassword from '../../../app/change-password';
import ForgotPassword from '../../../app/(auth)/forgot-password';

const account = { id: 'u1', email: 'google.user@gmail.com', credentials_set: true };
function mount(element: React.ReactElement) {
  let renderer: any;
  act(() => { renderer = TestRenderer.create(element); });
  return renderer;
}
const node = (renderer: any, testID: string) => renderer.root.find(
  (item: any) => typeof item.type === 'string' && item.props.testID === testID,
);

function fillChangePassword(renderer: any, next: string, confirm: string) {
  act(() => {
    node(renderer, 'cp-current').props.onChangeText('old-password');
    node(renderer, 'cp-new').props.onChangeText(next);
    node(renderer, 'cp-confirm').props.onChangeText(confirm);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.user = account;
  mockAuth.emailFeaturesEnabled = true;
  mockAuth.sessionMode = 'online';
  mockApi.mockResolvedValue({ ok: true, message: 'If this email exists, a reset link has been sent.' });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('offers email recovery without requiring the previous password', () => {
  const renderer = mount(<ChangePassword />);
  expect(node(renderer, 'cp-submit').props.disabled).toBe(true);
  act(() => node(renderer, 'cp-forgot-password').props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/(auth)/forgot-password');
  expect(mockApi).not.toHaveBeenCalled();
});

it('starts the form with Current password and checks length when confirmation receives focus', () => {
  const renderer = mount(<ChangePassword />);
  expect(renderer.root.findAll((item: any) => item.type === 'T' && item.props.children ===
    'Use your current password to set a new password for your account.')).toHaveLength(0);
  fillChangePassword(renderer, 'abcdefg8', '');
  expect(node(renderer, 'cp-new').props.helper).toBe('Use at least 9 characters');
  expect(node(renderer, 'cp-new').props.error).toBeNull();
  expect(node(renderer, 'cp-submit').props.disabled).toBe(true);

  act(() => node(renderer, 'cp-confirm').props.onFocus());
  expect(node(renderer, 'cp-new').props.error).toBe('Password must be at least 9 characters');
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();
  act(() => node(renderer, 'cp-new').props.onChangeText('abcdef8'));
  expect(node(renderer, 'cp-new').props.error).toBeNull();
  act(() => node(renderer, 'cp-confirm').props.onFocus());
  expect(node(renderer, 'cp-new').props.error).toBe('Password must be at least 9 characters');
});

it('shows a mismatch only on pressing Update password, then clears it when either field is edited', async () => {
  const renderer = mount(<ChangePassword />);
  fillChangePassword(renderer, 'abcdefg89', 'partial');
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();
  expect(node(renderer, 'cp-submit').props.disabled).toBe(false);

  await act(async () => { await node(renderer, 'cp-submit').props.onPress(); });
  expect(node(renderer, 'cp-confirm').props.error).toBe('Passwords do not match');
  act(() => node(renderer, 'cp-confirm').props.onChangeText('different'));
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();

  await act(async () => { await node(renderer, 'cp-submit').props.onPress(); });
  expect(node(renderer, 'cp-confirm').props.error).toBe('Passwords do not match');
  act(() => node(renderer, 'cp-new').props.onChangeText('another-password'));
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();
  expect(mockApi).not.toHaveBeenCalled();
});

it('checks length on update even when confirmation was filled without focus', async () => {
  const renderer = mount(<ChangePassword />);
  fillChangePassword(renderer, 'abcdefg8', 'abcdefg8');
  await act(async () => { await node(renderer, 'cp-submit').props.onPress(); });
  expect(node(renderer, 'cp-new').props.error).toBe('Password must be at least 9 characters');
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();
  expect(mockApi).not.toHaveBeenCalled();
});

it('reveals a mismatch on web mouse hover without submitting', () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const renderer = mount(<ChangePassword />);
  const enterUpdateButton = (pointerType: string) => act(() => {
    node(renderer, 'cp-update-action').props.onPointerEnter({ nativeEvent: { pointerType } });
  });
  fillChangePassword(renderer, 'abcdefg89', 'different');
  enterUpdateButton('touch');
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();

  enterUpdateButton('mouse');
  expect(node(renderer, 'cp-confirm').props.error).toBe('Passwords do not match');
  act(() => node(renderer, 'cp-confirm').props.onChangeText('abcdefg89'));
  enterUpdateButton('mouse');
  expect(node(renderer, 'cp-confirm').props.error).toBeNull();
  expect(mockApi).not.toHaveBeenCalled();
});

it('submits matching nine-character passwords and retains the success flow', async () => {
  jest.useFakeTimers();
  const renderer = mount(<ChangePassword />);
  fillChangePassword(renderer, 'abcdefg89', 'abcdefg89');
  await act(async () => { await node(renderer, 'cp-submit').props.onPress(); });

  expect(mockApi).toHaveBeenCalledTimes(1);
  expect(mockApi).toHaveBeenCalledWith('/auth/change-password', {
    method: 'POST', body: { current_password: 'old-password', new_password: 'abcdefg89' },
  });
  expect(mockToast).toHaveBeenCalledWith('Password updated', 'success');
  act(() => jest.advanceTimersByTime(700));
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('disables the email recovery entry point during an offline account session', () => {
  mockAuth.sessionMode = 'offline';
  const renderer = mount(<ChangePassword />);
  fillChangePassword(renderer, 'abcdefg89', 'abcdefg89');
  expect(node(renderer, 'cp-submit').props.disabled).toBe(true);
  expect(node(renderer, 'cp-forgot-password').props.disabled).toBe(true);
});

it('prefills the signed-in email and requests a link without a password or sign-out', async () => {
  const renderer = mount(<ForgotPassword />);
  expect(node(renderer, 'forgot-pw-email').props.value).toBe(account.email);
  expect(mockApi).not.toHaveBeenCalled();
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(mockApi).toHaveBeenCalledWith('/auth/request-password-reset', {
    method: 'POST', body: { email: account.email }, auth: false,
  });
  expect(mockReplace).not.toHaveBeenCalled();
  expect(node(renderer, 'forgot-pw-back').props.label).toBe('Back to password settings');
  act(() => node(renderer, 'forgot-pw-back').props.onPress());
  expect(mockReplace).toHaveBeenCalledWith('/change-password');
});

it('prefills the saved login email for a signed-out user', () => {
  mockAuth.user = null;
  mockAuth.savedEmail = 'saved.user@gmail.com';
  const renderer = mount(<ForgotPassword />);
  expect(node(renderer, 'forgot-pw-email').props.value).toBe('saved.user@gmail.com');
  delete mockAuth.savedEmail;
});

it('explains that verification comes before recovery without exposing account status', async () => {
  const renderer = mount(<ForgotPassword />);
  expect(node(renderer, 'forgot-pw-verification-note').props.children).toContain('verified before');
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(node(renderer, 'forgot-pw-next-steps').props.children).toContain('verify your email first');
});

it('blocks recovery requests during offline sessions', async () => {
  mockAuth.sessionMode = 'offline';
  const renderer = mount(<ForgotPassword />);
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(mockApi).not.toHaveBeenCalled();
  expect(node(renderer, 'forgot-pw-submit').props.disabled).toBe(true);
});

it('prefills an asynchronously restored account without overwriting an edited email', () => {
  mockAuth.user = undefined;
  const renderer = mount(<ForgotPassword />);
  expect(node(renderer, 'forgot-pw-email').props.value).toBe('');
  mockAuth.user = account;
  act(() => renderer.update(<ForgotPassword />));
  expect(node(renderer, 'forgot-pw-email').props.value).toBe(account.email);
  act(() => node(renderer, 'forgot-pw-email').props.onChangeText('another@gmail.com'));
  mockAuth.user = { ...account, email: 'restored@gmail.com' };
  act(() => renderer.update(<ForgotPassword />));
  expect(node(renderer, 'forgot-pw-email').props.value).toBe('another@gmail.com');
});

it.each(['', 'person@example.com'])('validates %p before sending a recovery email', async (email) => {
  mockAuth.user = null;
  const renderer = mount(<ForgotPassword />);
  act(() => node(renderer, 'forgot-pw-email').props.onChangeText(email));
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(mockApi).not.toHaveBeenCalled();
  expect(node(renderer, 'forgot-pw-email').props.error).toBeTruthy();
});

it('does not refill a deliberately cleared account email', async () => {
  const renderer = mount(<ForgotPassword />);
  act(() => node(renderer, 'forgot-pw-email').props.onChangeText(''));
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(node(renderer, 'forgot-pw-email').props.value).toBe('');
  expect(mockApi).not.toHaveBeenCalled();
});

it('keeps request failures retryable without showing a false email confirmation', async () => {
  mockApi.mockRejectedValueOnce(new Error('Please wait before requesting another email.'));
  const renderer = mount(<ForgotPassword />);
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(mockToast).toHaveBeenCalledWith('Please wait before requesting another email.', 'error');
  expect(node(renderer, 'forgot-pw-submit').props.loading).toBe(false);
  expect(renderer.root.findAllByProps({ testID: 'forgot-pw-back' })).toHaveLength(0);
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(node(renderer, 'forgot-pw-back').props.label).toBe('Back to password settings');
});

it('explains disabled delivery and prevents a misleading reset request', async () => {
  mockAuth.emailFeaturesEnabled = false;
  const renderer = mount(<ForgotPassword />);
  expect(node(renderer, 'forgot-pw-unavailable')).toBeDefined();
  expect(node(renderer, 'forgot-pw-submit').props.disabled).toBe(true);
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  expect(mockApi).not.toHaveBeenCalled();
});

it('preserves the existing signed-out recovery return path', async () => {
  mockAuth.user = null;
  const renderer = mount(<ForgotPassword />);
  act(() => node(renderer, 'forgot-pw-email').props.onChangeText('signed.out@gmail.com'));
  await act(async () => { await node(renderer, 'forgot-pw-submit').props.onPress(); });
  act(() => node(renderer, 'forgot-pw-back').props.onPress());
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
});
