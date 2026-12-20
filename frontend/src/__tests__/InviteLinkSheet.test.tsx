/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Share } from 'react-native';

import InviteLinkSheet from '../InviteLinkSheet';

const mockGet = jest.fn();
const mockReset = jest.fn();
const mockSetString = jest.fn();
const mockToastShow = jest.fn();
const mockRefreshConfig = jest.fn();

jest.mock('expo-clipboard', () => ({ setStringAsync: (...args: unknown[]) => mockSetString(...args) }));
jest.mock('../api', () => ({
  getTripInviteLink: (...args: unknown[]) => mockGet(...args),
  resetTripInviteLink: (...args: unknown[]) => mockReset(...args),
}));
jest.mock('../ThemeContext', () => ({ useTheme: () => ({ colors: { primary: '#153', danger: '#c00' } }) }));
jest.mock('../T', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('T', props, props.children) };
});
jest.mock('../ui', () => {
  const R = require('react');
  return {
    Button: (props: any) => R.createElement('Button', props),
    Sheet: (props: any) => R.createElement('Sheet', props, props.children),
    useToast: () => ({ show: mockToastShow }),
  };
});

const trip = { id: 'trip-1', name: 'South India', code: 'ABC123', owner_id: 'owner', user_ids: ['owner', 'member'] };
const url = `https://tripsplitter-web.vercel.app/invite/${'a'.repeat(43)}`;
const replacementUrl = `https://tripsplitter-web.vercel.app/invite/${'b'.repeat(43)}`;
const replacementCode = 'NEW456';
const apkDownload = 'https://tripsplitter-web.vercel.app/download/android';
const invitation = 'You have been invited to join the group "South India" on Splitora.\n\n';
const apkCopy = `\n\nDownload the latest Splitora APK for Android:\n${apkDownload}`;

async function mount(canReset = false) {
  const onClose = jest.fn();
  const onCodeChange = jest.fn();
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <InviteLinkSheet trip={trip} userId={canReset ? 'owner' : 'member'} canReset={canReset}
        isApplicationAdmin={false} refreshRuntimeConfig={mockRefreshConfig} onCodeChange={onCodeChange} onClose={onClose} />,
    );
  });
  const button = (id: string) => renderer.root.findAll(node => node.type === 'Button' && node.props.testID === id)[0];
  const press = (id: string) => act(async () => { button(id)!.props.onPress(); });
  const visibleText = () => renderer.root.findAll(node => node.type === 'T').map(({ props }) => props.children).join(' ');
  return { renderer, onClose, onCodeChange, button, press, visibleText };
}

beforeEach(() => {
  mockRefreshConfig.mockReset().mockResolvedValue({ inviteLinksEnabled: true });
  mockGet.mockReset().mockResolvedValue({ url, code: trip.code });
  mockReset.mockReset().mockResolvedValue({ url: replacementUrl, code: replacementCode });
  mockSetString.mockReset().mockResolvedValue(true);
  mockToastShow.mockReset();
  jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
});

afterEach(() => jest.restoreAllMocks());

it('fetches and copies only the URL for a regular member', async () => {
  const { onClose, button, press, visibleText } = await mount();

  expect(mockRefreshConfig).toHaveBeenCalledTimes(1);
  expect(mockGet).toHaveBeenCalledWith(trip.id);
  expect(visibleText()).not.toContain(url);
  expect(button('invite-reset-link')).toBeUndefined();
  await press('invite-copy-link');

  expect(mockSetString).toHaveBeenCalledWith(url);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockToastShow).toHaveBeenCalledWith('Link copied.', 'success');
});

it.each([false, new Error('Clipboard permission denied')])('keeps the sheet open for clipboard failure %p', async failure => {
  if (failure instanceof Error) mockSetString.mockRejectedValueOnce(failure);
  else mockSetString.mockResolvedValueOnce(failure);
  const { onClose, press, visibleText } = await mount();
  await press('invite-copy-link');
  expect(visibleText()).toContain('Could not copy the link. Try again.');
  expect(onClose).not.toHaveBeenCalled();
  expect(mockToastShow).not.toHaveBeenCalled();
  await press('invite-copy-link');
  expect(mockToastShow).toHaveBeenCalledWith('Link copied.', 'success');
});

it('shares the current link, group code, and APK download', async () => {
  const { press } = await mount();
  await press('invite-share-link');
  expect(Share.share).toHaveBeenCalledWith({
    message: invitation + `Open the invitation link:\n${url}\n\nGroup code: ABC123\n`
      + 'You can also enter this code in Splitora to join manually.' + apkCopy,
  });
  expect(mockGet).toHaveBeenCalledTimes(1);
});

it('handles native and web share cancellation without a fallback share', async () => {
  const abort = Object.assign(new Error('Cancelled'), { name: 'AbortError' });
  jest.mocked(Share.share).mockResolvedValueOnce({ action: Share.dismissedAction }).mockRejectedValueOnce(abort);
  const { onClose, press, visibleText } = await mount();
  await press('invite-share-link');
  await press('invite-share-link');
  expect(Share.share).toHaveBeenCalledTimes(2);
  expect(visibleText()).not.toContain('Could not share');
  expect(onClose).not.toHaveBeenCalled();
});

it('shows a share error and leaves copy available', async () => {
  jest.mocked(Share.share).mockRejectedValueOnce(new Error('Share is not supported in this browser'));
  const { button, press, visibleText } = await mount();
  await press('invite-share-link');
  expect(Share.share).toHaveBeenCalledTimes(1);
  expect(visibleText()).toContain('Could not share the link. Try again or copy the link.');
  expect(button('invite-copy-link')?.props.disabled).toBe(false);
});

it('offers code sharing while secure links are disabled', async () => {
  mockRefreshConfig.mockResolvedValueOnce({ inviteLinksEnabled: false });
  const { button, press } = await mount(true);
  await press('invite-share-code');
  expect(mockGet).not.toHaveBeenCalled();
  for (const id of ['invite-copy-link', 'invite-share-link', 'invite-reset-link', 'invite-retry']) {
    expect(button(id)).toBeUndefined();
  }
  expect(Share.share).toHaveBeenCalledWith({
    message: invitation + 'Group code: ABC123\nEnter this code in Splitora to join the group.' + apkCopy,
  });
});

it.each(['config', 'link'])('offers code sharing and retries a failed %s request', async request => {
  (request === 'config' ? mockRefreshConfig : mockGet).mockRejectedValueOnce(new Error('Connection unavailable'));
  const { button, press, visibleText } = await mount();
  expect(visibleText()).toContain('Could not load the group link.');
  expect(button('invite-share-code')).toBeDefined();
  await press('invite-retry');
  expect(mockRefreshConfig).toHaveBeenCalledTimes(2);
  expect(button('invite-copy-link')).toBeDefined();
  expect(button('invite-share-code')).toBeUndefined();
});

it('confirms rotation and shares the replacement URL and code together after reopening', async () => {
  const { renderer, onClose, onCodeChange, press, visibleText } = await mount(true);
  await press('invite-reset-link');
  expect(visibleText()).toContain('The current link and code will stop working for this group immediately.');
  await press('invite-reset-cancel');
  expect(mockReset).not.toHaveBeenCalled();

  await press('invite-reset-link');
  await press('invite-reset-confirm');
  expect(mockReset).toHaveBeenCalledWith(trip.id);
  expect(onCodeChange).toHaveBeenLastCalledWith(trip.id, replacementCode);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockToastShow).toHaveBeenCalledWith('New group link and code ready.', 'success');
  act(() => renderer.unmount());

  mockGet.mockResolvedValueOnce({ url: replacementUrl, code: replacementCode });
  const next = await mount(true);
  await next.press('invite-share-link');
  expect(Share.share).toHaveBeenLastCalledWith({
    message: invitation + `Open the invitation link:\n${replacementUrl}\n\nGroup code: ${replacementCode}`
      + '\nYou can also enter this code in Splitora to join manually.' + apkCopy,
  });
  await next.press('invite-copy-link');
  expect(mockSetString).toHaveBeenCalledWith(replacementUrl);
});
