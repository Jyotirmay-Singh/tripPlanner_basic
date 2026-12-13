/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { Linking } from 'react-native';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

const mockGetImpact = jest.fn();
const mockDeleteAccount = jest.fn();
const mockFinalize = jest.fn();
let mockUser: { id: string } | null;

jest.mock('../api', () => ({
  getAccountDeletionImpact: (...args: unknown[]) => mockGetImpact(...args),
  deleteAccount: (...args: unknown[]) => mockDeleteAccount(...args),
}));
jest.mock('../AuthContext', () => ({
  useAuth: () => ({ user: mockUser, finalizeAccountDeletion: mockFinalize }),
}));
jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    colors: { border: '#d5dad7', danger: '#b42318', warning: '#b26a00' },
  }),
}));
jest.mock('../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../ui', () => {
  const R = require('react');
  const stub = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return { Button: stub('Button'), Card: stub('Card'), Icon: stub('Icon'), Input: stub('Input'), Screen: stub('Screen') };
});

import DeleteAccountScreen from '../../app/delete-account';
import type { AccountDeletionImpact, TripDeletionImpact } from '../api';
import { SUPPORT_EMAIL } from '../communitySafety';

const CLEAR_IMPACT: AccountDeletionImpact = {
  account_deletion_allowed: true,
  blockers: [],
  defaults: { trip_action: 'keep' },
  privacy: { deleted: [], retained: [] },
  trips: [],
};

const UNSETTLED_TRIP: TripDeletionImpact = {
  trip_id: 'unsettled',
  trip_name: 'South India',
  currency: 'INR',
  identity: { type: 'individual', member_id: 'm1', member_name: 'Ada' },
  position: '5678',
  family_position: null,
  unsettled_family_members: [],
  settled: false,
  leave_eligible: false,
  dissolve_family_eligible: false,
  requires_family_dissolution: false,
  available_actions: ['keep'],
  default_action: 'keep',
  active_payment_blocker: false,
  ownership: { is_owner: false, transfer_required: false, successor: null, requires_trip_deletion: false },
  blockers: [{ code: 'membership_unsettled', message: 'Settle first.', resolution: 'settle_up', actions: ['leave'] }],
};

const BLOCKED_IMPACT: AccountDeletionImpact = {
  ...CLEAR_IMPACT,
  account_deletion_allowed: false,
  blockers: [
    {
      code: 'owner_trip_requires_deletion',
      message: 'Delete Something before deleting the account.',
      resolution: 'delete_trip_first',
      actions: ['delete_account'],
    },
    {
      code: 'active_payment_attempt',
      message: 'Resolve the active UPI payment in Goa first.',
      resolution: 'resolve_payment',
      actions: ['delete_account'],
    },
  ],
  trips: [{
    ...UNSETTLED_TRIP,
    trip_id: 'owned',
    trip_name: 'Something',
    position: '0',
    settled: true,
    ownership: { is_owner: true, transfer_required: false, successor: null, requires_trip_deletion: true },
    blockers: [],
  }, UNSETTLED_TRIP],
};

let renderer: ReactTestRenderer;

function mount(impact = CLEAR_IMPACT) {
  mockGetImpact.mockResolvedValue(impact);
  act(() => { renderer = TestRenderer.create(<DeleteAccountScreen />); });
  return renderer.root;
}

function byTestId(root: ReactTestInstance, id: string) {
  return root.findAll((node) => node.props.testID === id)[0];
}

function enterConfirmation(root: ReactTestInstance, value: string) {
  act(() => byTestId(root, 'delete-account-confirmation').props.onChangeText(value));
}

function continueButton(root: ReactTestInstance) {
  return byTestId(root, 'delete-account-continue');
}

async function pressContinue(root: ReactTestInstance) {
  await act(async () => { continueButton(root).props.onPress(); });
}

beforeEach(() => {
  jest.resetAllMocks();
  mockUser = { id: 'u1' };
});

afterEach(() => {
  act(() => renderer.unmount());
  jest.restoreAllMocks();
});

it('checks only after entering exact uppercase DELETE and tapping Continue', async () => {
  const root = mount();
  expect(continueButton(root).props.disabled).toBe(true);
  for (const value of ['delete', 'DELETE ']) {
    enterConfirmation(root, value);
    expect(continueButton(root).props.disabled).toBe(true);
    await pressContinue(root);
  }
  expect(mockGetImpact).not.toHaveBeenCalled();

  enterConfirmation(root, 'DELETE');
  expect(continueButton(root).props.disabled).toBe(false);
  expect(mockGetImpact).not.toHaveBeenCalled();
  await pressContinue(root);

  expect(mockGetImpact).toHaveBeenCalledTimes(1);
  expect(root.findAll((node) => node.type === 'T' && node.props.accessibilityRole === 'header')[0].props.children)
    .toBe('No blockers found');
  expect(byTestId(root, 'delete-account-support')).toBeDefined();
});

it('shows all account blockers and the unsettled balance without deleting or signing out', async () => {
  const root = mount(BLOCKED_IMPACT);
  enterConfirmation(root, 'DELETE');
  expect(continueButton(root).props.disabled).toBe(false);
  await pressContinue(root);

  const result = byTestId(root, 'delete-account-result');
  const copy = result.findAll((row) => row.type === 'T').map((row) => row.props.children);
  expect(copy).toEqual(expect.arrayContaining([
    'What’s blocking deletion',
    'Delete Something before deleting the account.',
    'No linked account can take ownership of this group.',
    'Resolve the active UPI payment in Goa first.',
  ]));
  const unsettled = byTestId(result, 'delete-account-unsettled');
  expect(unsettled.findAll((row) => row.type === 'T').map((row) => [row.props.children].flat().join('')))
    .toEqual(expect.arrayContaining([
      'If you keep these groups, tell Support you understand that unsettled balances may remain.',
      'South India',
      'Your position INR +5,678',
    ]));
  expect(mockGetImpact).toHaveBeenCalledTimes(1);
  expect(mockDeleteAccount).not.toHaveBeenCalled();
  expect(mockFinalize).not.toHaveBeenCalled();
});

it('rechecks on the next tap and lets the user retry a failed check', async () => {
  const root = mount();
  mockGetImpact.mockResolvedValueOnce(BLOCKED_IMPACT).mockRejectedValueOnce(new Error('Network error'));
  enterConfirmation(root, 'DELETE');
  await pressContinue(root);
  expect(byTestId(root, 'delete-account-result')).toBeDefined();
  await pressContinue(root);

  expect(byTestId(root, 'delete-account-result')).toBeUndefined();
  const error = byTestId(root, 'delete-account-check-error');
  expect(error.props.accessibilityRole).toBe('alert');
  expect(error.props.children).toContain('tap Continue to try again');
  expect(continueButton(root).props.disabled).toBe(false);
  expect(byTestId(root, 'delete-account-support')).toBeDefined();

  await pressContinue(root);
  expect(mockGetImpact).toHaveBeenCalledTimes(3);
  expect(byTestId(root, 'delete-account-check-error')).toBeUndefined();
  expect(root.findAll((node) => node.type === 'T' && node.props.accessibilityRole === 'header')[0].props.children)
    .toBe('No blockers found');
});

it('names the linked groups when the server summarizes multiple pending payments', async () => {
  const root = mount({
    ...BLOCKED_IMPACT,
    blockers: [{
      ...BLOCKED_IMPACT.blockers[1],
      message: 'Resolve the active UPI payment in your linked groups first.',
    }],
    trips: [UNSETTLED_TRIP, { ...UNSETTLED_TRIP, trip_id: 'goa', trip_name: 'Goa' }]
      .map((trip) => ({ ...trip, settled: true, position: '0', active_payment_blocker: true })),
  });
  enterConfirmation(root, 'DELETE');
  await pressContinue(root);

  const copy = byTestId(root, 'delete-account-result').findAll((node) => node.type === 'T')
    .map((row) => row.props.children);
  expect(copy).toEqual(expect.arrayContaining([
    'Resolve the active UPI payment in your linked groups first.',
    'Goa',
    'South India',
  ]));
});

it('shows a balance that needs group-admin review without presenting a missing amount as zero', async () => {
  const root = mount({
    ...CLEAR_IMPACT,
    trips: [{
      ...UNSETTLED_TRIP,
      position: null,
      blockers: [{
        code: 'ledger_reconciliation_required', message: 'Reconcile the ledger.',
        resolution: 'none', actions: ['leave', 'dissolve_family'],
      }],
    }],
  });
  enterConfirmation(root, 'DELETE');
  await pressContinue(root);

  const result = byTestId(root, 'delete-account-result');
  const copy = result.findAll((row) => row.type === 'T').map((row) => row.props.children);
  expect(copy).toContain('Ask the group owner to review the balance.');
  expect(copy).not.toContain('No blockers found');
  expect(copy.flat()).not.toContain('Your position ');
});

it('prevents duplicate checks and cancels the account review when the signed-in user changes', async () => {
  const root = mount();
  mockGetImpact.mockImplementation(() => new Promise(() => {}));
  enterConfirmation(root, 'DELETE');
  act(() => {
    const press = continueButton(root).props.onPress;
    press();
    press();
  });
  expect(continueButton(root).props.loading).toBe(true);
  expect(mockGetImpact).toHaveBeenCalledTimes(1);
  const signal = mockGetImpact.mock.calls[0][0] as AbortSignal;

  mockUser = { id: 'u2' };
  act(() => renderer.update(<DeleteAccountScreen />));
  expect(signal.aborted).toBe(true);
  expect(continueButton(renderer.root).props.disabled).toBe(true);
  expect(continueButton(renderer.root).props.loading).toBe(false);
});

it('opens the Support request page and shows email instructions if the link fails', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('No handler')).mockResolvedValueOnce(undefined);
  const root = mount();
  const pressSupport = async () => {
    await act(async () => { byTestId(root, 'delete-account-support').props.onPress(); });
  };
  await pressSupport();

  expect(openURL).toHaveBeenCalledWith('https://tripsplitter-web.vercel.app/account-deletion');
  const error = byTestId(root, 'delete-account-support-error');
  expect(error.props.children.join('')).toContain(`Email ${SUPPORT_EMAIL} from your registered Gmail`);
  expect(mockGetImpact).not.toHaveBeenCalled();

  await pressSupport();
  expect(byTestId(root, 'delete-account-support-error')).toBeUndefined();
});
