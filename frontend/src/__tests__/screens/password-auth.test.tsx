/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { GMAIL_ONLY_MESSAGE } from '../../validation';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockSignIn = jest.fn();
const mockRegister = jest.fn();
const mockRefresh = jest.fn();
const mockSignOut = jest.fn();
const mockForgetSavedEmail = jest.fn();
const mockToastShow = jest.fn();
const mockApi = jest.fn();
const mockAuthState: any = {
  savedEmail: null,
  emailFeaturesEnabled: true,
  signIn: mockSignIn,
  register: mockRegister,
  refresh: mockRefresh,
  signOut: mockSignOut,
  forgetSavedEmail: mockForgetSavedEmail,
  pendingInvitePath: null,
  mobileOnboardingPending: false,
  upiOnboardingPending: false,
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, back: jest.fn() }),
}));
jest.mock('../../AuthContext', () => ({ useAuth: () => mockAuthState }));
jest.mock('../../ThemeContext', () => ({
  useTheme: () => ({ colors: { primary: '#153', border: '#ccc', textMuted: '#666' } }),
}));
jest.mock('../../api', () => ({ api: (...args: any[]) => mockApi(...args) }));
jest.mock('../../GoogleSignInButton', () => {
  const R = require('react');
  return {
    __esModule: true,
    default: () => R.createElement('GoogleSignInButton'),
    googleAuthAvailable: false,
  };
});
jest.mock('../../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../../ui', () => {
  const R = require('react');
  return {
    __esModule: true,
    AuthShell: (props: any) => R.createElement('AuthShell', props, props.children),
    Card: (props: any) => R.createElement('Card', props, props.children),
    Input: (props: any) => R.createElement('Input', props),
    Button: (props: any) => R.createElement('Button', props),
    Icon: (props: any) => R.createElement('Icon', props),
    useToast: () => ({ show: mockToastShow }),
  };
});
jest.mock('../../ConfirmModal', () => 'ConfirmModal');

import Login from '../../../app/(auth)/login';
import Register from '../../../app/(auth)/register';
import SetCredentials from '../../../app/set-credentials';

const findByTestId = (renderer: any, testID: string) => renderer.root.find(
  (node: any) => typeof node.type === 'string' && node.props.testID === testID,
);
const hasTestId = (renderer: any, testID: string) => (
  renderer.root.findAll((node: any) => node.props?.testID === testID).length > 0
);

function mount(component: React.ReactElement) {
  let renderer: any;
  act(() => { renderer = TestRenderer.create(component); });
  return renderer;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthState.savedEmail = null;
  mockAuthState.emailFeaturesEnabled = true;
  mockAuthState.pendingInvitePath = null;
  mockAuthState.mobileOnboardingPending = false;
  mockAuthState.upiOnboardingPending = false;
  mockSignIn.mockResolvedValue({ mobile_number: '+919876543210' });
  mockRegister.mockResolvedValue(undefined);
  mockRefresh.mockResolvedValue(undefined);
  mockSignOut.mockResolvedValue(undefined);
  mockApi.mockResolvedValue({ ok: true });
});

describe('password-only authentication screens', () => {
  it('logs in with email and password and exposes recovery when email is enabled', async () => {
    const renderer = mount(<Login />);
    expect(hasTestId(renderer, 'login-pin')).toBe(false);
    expect(hasTestId(renderer, 'login-forgot-password-link')).toBe(true);

    act(() => findByTestId(renderer, 'login-email').props.onChangeText('person@gmail.com'));
    act(() => findByTestId(renderer, 'login-password').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'login-submit').props.onPress());

    expect(mockSignIn).toHaveBeenCalledWith('person@gmail.com', 'password123');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/dashboard');
  });

  it('checks the sign-in email on submit and clears the error when the address is edited', async () => {
    const renderer = mount(<Login />);
    const email = () => findByTestId(renderer, 'login-email');
    const password = () => findByTestId(renderer, 'login-password');
    const submit = () => findByTestId(renderer, 'login-submit').props.onPress();

    await act(async () => submit());
    expect(email().props.error).toBe('Enter your email');

    act(() => email().props.onChangeText('person@gmail.c'));
    expect(email().props.error).toBeNull();
    act(() => email().props.onChangeText('person@example.com'));
    act(() => password().props.onChangeText('password123'));
    expect(email().props.error).toBeNull();
    expect(mockToastShow).not.toHaveBeenCalledWith(GMAIL_ONLY_MESSAGE, 'error');

    await act(async () => password().props.onSubmitEditing());
    expect(email().props.error).toBe(GMAIL_ONLY_MESSAGE);
    expect(email().props.focusOnError).toBe(true);
    expect(mockSignIn).not.toHaveBeenCalled();

    act(() => email().props.onChangeText('person@gmail.com'));
    expect(email().props.error).toBeNull();
    await act(async () => submit());
    expect(mockSignIn).toHaveBeenCalledWith('person@gmail.com', 'password123');
  });

  it('shows the credential error returned for a Gmail sign-in', async () => {
    mockSignIn.mockRejectedValueOnce(new Error('Invalid email or password'));
    const renderer = mount(<Login />);
    act(() => findByTestId(renderer, 'login-email').props.onChangeText('person@gmail.com'));
    act(() => findByTestId(renderer, 'login-password').props.onChangeText('wrong-password'));
    await act(async () => findByTestId(renderer, 'login-submit').props.onPress());

    expect(mockToastShow).toHaveBeenCalledWith('Invalid email or password', 'error');
    expect(findByTestId(renderer, 'login-email').props.error).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('keeps password recovery discoverable when outbound email is temporarily disabled', () => {
    mockAuthState.emailFeaturesEnabled = false;
    const renderer = mount(<Login />);
    expect(hasTestId(renderer, 'login-forgot-password-link')).toBe(true);
  });

  it('submits the saved email restored after the sign-in form first renders', async () => {
    const renderer = mount(<Login />);
    mockAuthState.savedEmail = 'restored@gmail.com';
    act(() => renderer.update(<Login />));
    expect(hasTestId(renderer, 'login-email')).toBe(false);
    act(() => findByTestId(renderer, 'login-password').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'login-submit').props.onPress());
    expect(mockSignIn).toHaveBeenCalledWith('restored@gmail.com', 'password123');
    expect(mockToastShow).not.toHaveBeenCalledWith('Enter your email', 'error');
  });

  it('registers with name, email, and password without a PIN field', async () => {
    const renderer = mount(<Register />);
    expect(hasTestId(renderer, 'reg-pin')).toBe(false);

    act(() => findByTestId(renderer, 'reg-name').props.onChangeText('New User'));
    act(() => findByTestId(renderer, 'reg-email').props.onChangeText('new@gmail.com'));
    act(() => findByTestId(renderer, 'reg-password').props.onChangeText('password123'));
    act(() => findByTestId(renderer, 'reg-confirm-password').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'reg-submit').props.onPress());

    expect(mockRegister).toHaveBeenCalledWith('new@gmail.com', 'New User', 'password123');
    expect(mockReplace).toHaveBeenCalledWith('/set-mobile');
  });

  it('shows registration email guidance when the info button is opened', () => {
    const renderer = mount(<Register />);
    const dialogs = () => renderer.root.findAllByType('ConfirmModal' as any);
    const info = findByTestId(renderer, 'reg-email').props.labelAccessory;

    expect(info.props.accessibilityRole).toBe('button');
    expect(info.props.accessibilityLabel).toBe('Email requirements');
    expect(dialogs()).toHaveLength(0);

    act(() => info.props.onPress());
    expect(dialogs()[0].props.message).toBe('Only Gmail accounts are allowed.');
    act(() => dialogs()[0].props.actions[0].onPress());
    expect(dialogs()).toHaveLength(0);
  });

  it('checks the registration email on submit and lets the user correct it', async () => {
    const renderer = mount(<Register />);
    const email = () => findByTestId(renderer, 'reg-email');
    const submit = () => findByTestId(renderer, 'reg-submit').props.onPress();

    act(() => findByTestId(renderer, 'reg-name').props.onChangeText('New User'));
    await act(async () => submit());
    expect(email().props.error).toBe('Enter your email');

    act(() => email().props.onChangeText('new@gmail.c'));
    expect(email().props.error).toBeNull();
    act(() => email().props.onChangeText('new@example.com'));
    act(() => findByTestId(renderer, 'reg-password').props.onChangeText('password123'));
    act(() => findByTestId(renderer, 'reg-confirm-password').props.onChangeText('password123'));
    expect(email().props.error).toBeNull();

    await act(async () => submit());
    expect(email().props.error).toBe(GMAIL_ONLY_MESSAGE);
    expect(email().props.focusOnError).toBe(true);
    expect(mockRegister).not.toHaveBeenCalled();

    act(() => email().props.onChangeText('new@gmail.com'));
    expect(email().props.error).toBeNull();
    await act(async () => submit());
    expect(mockRegister).toHaveBeenCalledWith('new@gmail.com', 'New User', 'password123');
  });

  it('offers mobile setup after an explicit login without a saved number', async () => {
    mockSignIn.mockResolvedValueOnce({ mobile_number: null });
    const renderer = mount(<Login />);

    act(() => findByTestId(renderer, 'login-email').props.onChangeText('person@gmail.com'));
    act(() => findByTestId(renderer, 'login-password').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'login-submit').props.onPress());

    expect(mockReplace).toHaveBeenCalledWith('/set-mobile');
  });

  it('requires Google users to create a password and offers account switching instead of skip', async () => {
    mockAuthState.upiOnboardingPending = true;
    const renderer = mount(<SetCredentials />);
    expect(hasTestId(renderer, 'setcred-pin')).toBe(false);
    expect(hasTestId(renderer, 'setcred-skip')).toBe(false);
    expect(hasTestId(renderer, 'setcred-use-another')).toBe(true);

    act(() => findByTestId(renderer, 'setcred-password').props.onChangeText('password123'));
    act(() => findByTestId(renderer, 'setcred-confirm').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'setcred-submit').props.onPress());

    expect(mockApi).toHaveBeenCalledWith('/auth/set-credentials', {
      method: 'POST', body: { password: 'password123' },
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/set-upi');
  });

  it('continues a new Google account from password to mobile before UPI', async () => {
    const invite = `/invite/${'a'.repeat(43)}`;
    mockAuthState.pendingInvitePath = invite;
    mockAuthState.mobileOnboardingPending = true;
    mockAuthState.upiOnboardingPending = true;
    const renderer = mount(<SetCredentials />);

    act(() => findByTestId(renderer, 'setcred-password').props.onChangeText('password123'));
    act(() => findByTestId(renderer, 'setcred-confirm').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'setcred-submit').props.onPress());

    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/set-mobile', params: { returnTo: invite },
    });
  });

  it('does not recreate the optional UPI offer for a restored password-setup session', async () => {
    mockAuthState.upiOnboardingPending = false;
    const renderer = mount(<SetCredentials />);

    act(() => findByTestId(renderer, 'setcred-password').props.onChangeText('password123'));
    act(() => findByTestId(renderer, 'setcred-confirm').props.onChangeText('password123'));
    await act(async () => findByTestId(renderer, 'setcred-submit').props.onPress());

    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/dashboard');
  });

  it('clears the unfinished Google session when using another account', async () => {
    const renderer = mount(<SetCredentials />);
    await act(async () => findByTestId(renderer, 'setcred-use-another').props.onPress());
    expect(mockSignOut).toHaveBeenCalledWith(true);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });
});
