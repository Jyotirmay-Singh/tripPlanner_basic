/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const mockListAdminTrips = jest.fn();
const mockListAdminActivity = jest.fn();
const mockRevealCode = jest.fn();
const mockPreviewDeletion = jest.fn();
const mockConfirmDeletion = jest.fn();
const mockPush = jest.fn();
let mockUser: any = {
  id: 'application-admin',
  email: 'jyotirmaysingh03@gmail.com',
  is_super_admin: true,
};

jest.mock('expo-router', () => {
  const R = require('react');
  return {
    useFocusEffect: (effect: any) => R.useEffect(effect, [effect]),
    useRouter: () => ({ push: mockPush }),
  };
});
jest.mock('../api', () => ({
  listAdminTrips: (...args: any[]) => mockListAdminTrips(...args),
  listAdminActivity: (...args: any[]) => mockListAdminActivity(...args),
  revealAdminJoiningCode: (...args: any[]) => mockRevealCode(...args),
  previewAdminGroupDeletion: (...args: any[]) => mockPreviewDeletion(...args),
  confirmAdminGroupDeletion: (...args: any[]) => mockConfirmDeletion(...args),
}));
jest.mock('../AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#123', primaryText: '#fff', overlayOnPrimary: '#ffffff22',
      surface: '#fff', surfaceMuted: '#eee', border: '#ddd', textMuted: '#666', danger: '#c00',
    },
  }),
}));
jest.mock('../date', () => ({ formatTripDates: () => 'Sep 9–10, 2026' }));
jest.mock('../format', () => ({ formatMoney: (value: number) => String(value) }));
jest.mock('../T', () => {
  const R = require('react');
  const RN = require('react-native');
  return { __esModule: true, default: (props: any) => R.createElement(RN.Text, props, props.children) };
});
jest.mock('../TabPageHeader', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('TabPageHeader', props, props.action) };
});
jest.mock('../ui', () => {
  const R = require('react');
  const host = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return {
    Button: host('Button'),
    Card: host('Card'),
    EmptyState: host('EmptyState'),
    Icon: host('Icon'),
    Input: host('Input'),
    SegmentedControl: host('SegmentedControl'),
    SkeletonCard: host('SkeletonCard'),
    Sheet: host('Sheet'),
    TabScreen: host('TabScreen'),
  };
});

import AdminScreen from '../../app/(tabs)/admin';

const trip = (id: string, name: string) => ({
  id,
  name,
  status: 'active',
  creator_name: 'Creator',
  created_at: '2026-09-09T10:00:00Z',
  last_activity_at: '2026-09-10T10:00:00Z',
  member_count: 2,
  expense_count: 3,
  receipt_count: 1,
  payment_proof_count: 2,
  chat_bucket: '100–999',
});

beforeEach(() => {
  mockUser = {
    id: 'application-admin',
    email: 'jyotirmaysingh03@gmail.com',
    is_super_admin: true,
  };
  mockListAdminTrips.mockReset();
  mockListAdminActivity.mockReset();
  mockRevealCode.mockReset();
  mockPreviewDeletion.mockReset();
  mockConfirmDeletion.mockReset();
  mockPush.mockReset();
});

it('opens private controls and requires a reason and exact name for each deletion review', async () => {
  mockListAdminTrips.mockResolvedValue({ items: [trip('t1', 'First')], total: 1, next_cursor: null });
  mockRevealCode.mockResolvedValue({ code: 'AB2CD3' });
  mockPreviewDeletion
    .mockResolvedValueOnce({ status: 'ready', group_name: 'First', review_id: 'review-1' })
    .mockResolvedValueOnce({ status: 'ready', group_name: 'First', review_id: 'review-2' });
  mockConfirmDeletion
    .mockRejectedValueOnce(new Error('The group changed after review.'))
    .mockResolvedValueOnce({ status: 'deleted' });
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => { renderer = TestRenderer.create(<AdminScreen />); });
  act(() => renderer.root.find(node => node.props.testID === 'admin-trip-t1').props.onPress());
  const button = (label: string) => renderer.root.find(node => node.type === 'Button' && node.props.label === label);
  const input = (label: string) => renderer.root.find(node => node.type === 'Input' && node.props.label === label);
  expect(mockPush).not.toHaveBeenCalled();
  expect(renderer.root.findAll(node => node.props.testID === 'admin-joining-code')).toHaveLength(0);
  await act(async () => { await button('Reveal joining code').props.onPress(); });
  expect(mockRevealCode).toHaveBeenCalledWith('t1', expect.anything());
  expect(renderer.root.findAll(node => node.props.testID === 'admin-joining-code')[0].props.children).toBe('AB2CD3');
  await act(async () => { await button('Review deletion').props.onPress(); });
  expect(button('Delete permanently').props.disabled).toBe(true);
  act(() => {
    input('Reason for deletion').props.onChangeText('Test cleanup');
    input('Type the group name to confirm').props.onChangeText('First');
  });
  expect(button('Delete permanently').props.disabled).toBe(false);
  await act(async () => { await button('Delete permanently').props.onPress(); });
  expect(mockConfirmDeletion).toHaveBeenCalledWith('t1', {
    review_id: 'review-1', group_name: 'First', reason: 'Test cleanup',
  });
  expect(input('Type the group name to confirm').props.value).toBe('');
  expect(button('Delete permanently').props.disabled).toBe(true);
  act(() => { input('Type the group name to confirm').props.onChangeText('First'); });
  await act(async () => { await button('Delete permanently').props.onPress(); });
  expect(mockConfirmDeletion).toHaveBeenLastCalledWith('t1', {
    review_id: 'review-2', group_name: 'First', reason: 'Test cleanup',
  });
  expect(renderer.root.findAll(node => node.props.testID === 'admin-group-actions')).toHaveLength(0);
  act(() => renderer.unmount());
});

it('loads once, keeps its cursor stable, and appends the next trip page', async () => {
  mockListAdminTrips
    .mockResolvedValueOnce({ items: [trip('t2', 'Second')], total: 2, next_cursor: 'cursor-1' })
    .mockResolvedValueOnce({ items: [trip('t1', 'First')], total: 2, next_cursor: null });
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(<AdminScreen />);
  });

  expect(mockListAdminTrips).toHaveBeenCalledTimes(1);
  expect(mockListAdminTrips).toHaveBeenLastCalledWith({ query: '', cursor: null });
  await act(async () => {
    await renderer.root.findByProps({ testID: 'admin-load-more' }).props.onPress();
  });

  expect(mockListAdminTrips).toHaveBeenCalledTimes(2);
  expect(mockListAdminTrips).toHaveBeenLastCalledWith({ query: '', cursor: 'cursor-1' });
  expect(renderer.root.findByProps({ testID: 'admin-trip-t2' })).toBeTruthy();
  expect(renderer.root.findByProps({ testID: 'admin-trip-t1' })).toBeTruthy();
  act(() => renderer.unmount());
});

it('switches to the immutable activity view and hides trip search', async () => {
  mockListAdminTrips.mockResolvedValue({ items: [], total: 0, next_cursor: null });
  mockListAdminActivity.mockResolvedValue({
    items: [{
      id: 'audit-1', actor_user_id: 'application-admin',
      actor_email: 'jyotirmaysingh03@gmail.com', action: 'expense.updated',
      trip_id: 't1', trip_name: 'Client trip', resource_type: 'expense',
      resource_id: 'e1', changed_fields: ['amount'], created_at: '2026-09-09T10:00:00Z',
    }],
    total: 1,
    next_cursor: null,
  });
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(<AdminScreen />);
  });
  await act(async () => {
    renderer.root.findByProps({ testIDPrefix: 'admin-view' }).props.onChange('activity');
  });

  expect(mockListAdminActivity).toHaveBeenCalledTimes(1);
  expect(renderer.root.findAllByProps({ testID: 'admin-trip-search' })).toHaveLength(0);
  expect(renderer.root.findByProps({ testID: 'admin-activity-audit-1' })).toBeTruthy();
  act(() => renderer.unmount());
});

it('denies the route when a non-admin reaches it directly', async () => {
  mockUser = { id: 'member', email: 'member@gmail.com', is_super_admin: false };
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(<AdminScreen />);
  });

  expect(renderer.root.findByProps({ testID: 'admin-denied' })).toBeTruthy();
  expect(JSON.stringify(renderer.toJSON())).toContain('You don’t have access to this page.');
  expect(JSON.stringify(renderer.toJSON())).not.toMatch(/application admin|admin access/i);
  expect(mockListAdminTrips).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});
