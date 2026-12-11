/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const mockReplace = jest.fn();
const mockApi = jest.fn();
const mockRefresh = jest.fn();
const mockUser = { id: 'u1' };
const mockPendingInvitePath = `/invite/${'a'.repeat(32)}`;
const mockState = {
  review_required: false,
  accepted: false,
  permissions: { account: true },
  blocks: [{ blocked_user_id: 'u2', name: 'Another person' }],
  children: [{ id: 'saved-child' }],
};

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('../api', () => ({ api: (...args: unknown[]) => mockApi(...args) }));
jest.mock('../AuthContext', () => ({
  useAuth: () => ({ user: mockUser, pendingInvitePath: mockPendingInvitePath, sessionMode: 'online' }),
}));
jest.mock('../CommunityProvider', () => ({
  useCommunity: () => ({ state: mockState, refresh: mockRefresh, loading: false }),
}));
jest.mock('../useLogout', () => ({ useLogout: () => ({ confirmAndSignOut: jest.fn() }) }));
jest.mock('../LegalLinks', () => () => null);
jest.mock('../T', () => {
  const react = require('react');
  return (props: any) => react.createElement('Text', props, props.children);
});
jest.mock('../ui', () => {
  const react = require('react');
  const host = (name: string) => (props: any) => react.createElement(name, props, props.children);
  return { Screen: host('Screen'), Card: host('Card'), Button: host('Button'), Input: host('Input') };
});

import CommunitySettings from '../../app/community-settings';

it('preserves an invite without an age or Terms form or legacy unblock controls', () => {
  let view: ReturnType<typeof TestRenderer.create>;
  act(() => { view = TestRenderer.create(<CommunitySettings />); });
  const root = view!.root;
  expect(root.findAll((node) => node.props.testID === 'community-terms-check')).toHaveLength(0);
  expect(root.findAll((node) => node.props.testID === 'guardian-email')).toHaveLength(0);
  expect(root.findAll((node) => node.props.label === 'Unblock Another person')).toHaveLength(0);
  expect(root.findAll((node) => node.props.label === 'Delete account')).toHaveLength(0);
  expect(root.find((node) => node.type === 'Button' && node.props.label === 'Contact support')).toBeDefined();
  act(() => { root.find((node) => node.type === 'Button' && node.props.testID === 'community-continue').props.onPress(); });
  expect(mockReplace).toHaveBeenCalledWith(mockPendingInvitePath);
  expect(mockApi).not.toHaveBeenCalled();
  act(() => view!.unmount());
});
