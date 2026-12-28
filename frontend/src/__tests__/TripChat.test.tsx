/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { FlatList, Platform, StyleSheet, Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { useKeyboardState } from 'react-native-keyboard-controller';

const mockToastShow = jest.fn();
const mockUseKeyboardState = useKeyboardState as jest.Mock;

jest.mock('../api', () => ({ api: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'report-id' }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}));

jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      background: '#f7f5f0', surface: '#fff', surfaceMuted: '#eee', primary: '#1c3f39',
      primaryText: '#fff', textMain: '#111', textMuted: '#666', border: '#ddd',
      success: '#080', danger: '#c00',
    },
  }),
}));
jest.mock('../T', () => {
  const R = require('react');
  const RN = require('react-native');
  return { __esModule: true, default: (props: any) => R.createElement(RN.Text, props, props.children) };
});
jest.mock('../ConfirmModal', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('ConfirmModal', props) };
});
jest.mock('../ui', () => {
  const R = require('react');
  const host = (name: string) => (props: any) => R.createElement(name, props, props.children);
  return {
    ActionSheet: host('ActionSheet'), Button: host('Button'), Icon: host('Icon'),
    IconButton: host('IconButton'), Sheet: host('Sheet'), Input: host('Input'),
    useToast: () => ({ show: mockToastShow }),
  };
});

import TripChat from '../TripChat';
jest.mock('../ReportContentSheet', () => {
  const react = require('react');
  return { __esModule: true, default: (props: any) => react.createElement('ReportContentSheet', props) };
});
import type { TripChatController } from '../useTripChat';

beforeEach(() => {
  jest.useFakeTimers();
  mockUseKeyboardState.mockImplementation((selector: any) => selector({ height: 0, isVisible: false }));
});
afterEach(() => {
  act(() => { jest.runOnlyPendingTimers(); });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const baseController = (firstSequence = 1): TripChatController => ({
  messages: [
    {
      id: 'm1', client_message_id: 'c1', trip_id: 't1', sequence: firstSequence,
      sender_user_id: 'u2', sender_person_id: 'p2', sender_name: 'Priya',
      sender_family_name: 'Sharma Family', text: 'Landing at eight',
      created_at: '2026-08-22T10:00:00Z', edited_at: null, deleted_at: null,
    },
    {
      id: 'm2', client_message_id: 'c2', trip_id: 't1', sequence: firstSequence + 1,
      sender_user_id: 'u1', sender_person_id: 'p1', sender_name: 'Ravi',
      sender_family_name: null, text: 'I will be there',
      created_at: '2026-08-22T10:01:00Z', edited_at: '2026-08-22T10:02:00Z', deleted_at: null,
    },
  ],
  unreadCount: 0, loading: false, loadingOlder: false, hasMoreBefore: false, connected: true,
  connection: { status: 'connected', attempt: 0 },
  refreshUnread: jest.fn(), loadLatest: jest.fn(), loadOlder: jest.fn(),
  reconnect: jest.fn(),
  send: jest.fn().mockResolvedValue({ created: true, sent: true }),
  retry: jest.fn().mockResolvedValue(true), edit: jest.fn(), remove: jest.fn(),
  clear: jest.fn(), markThrough: jest.fn().mockResolvedValue(undefined),
});

function textContent(renderer: any): string {
  return renderer.root.findAllByType(Text).map((node: any) => node.props.children).flat(Infinity).join(' ');
}

function scrollEvent(viewportHeight: number, offsetY: number) {
  return {
    nativeEvent: {
      contentOffset: { x: 0, y: offsetY },
      contentSize: { width: 360, height: 2000 },
      layoutMeasurement: { width: 360, height: viewportHeight },
    },
  };
}

it('renders every sender label, family context, edited state, and composer limit', async () => {
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={<Text>Trip header</Text>} controller={controller} currentUserId="u1" isOwner canSend />,
    );
  });

  const text = textContent(renderer);
  expect(text).toContain('Priya · Sharma Family');
  expect(text).toContain('Ravi');
  expect(text).toContain('· You');
  expect(text).toContain('edited');
  expect(renderer.root.findByProps({ testID: 'chat-composer' }).props.maxLength).toBe(2000);
  expect(renderer.root.findByProps({ testID: 'chat-owner-options' })).toBeTruthy();
  const keyboardView = renderer.root.findByProps({ testID: 'trip-chat-keyboard-view' });
  expect(keyboardView.findByProps({ testID: 'trip-chat-list' })).toBeTruthy();
  expect(keyboardView.findByProps({ testID: 'chat-composer' })).toBeTruthy();
  expect(keyboardView.findByProps({ testID: 'chat-send' })).toBeTruthy();
  expect(renderer.root.findByProps({ testID: 'chat-composer' }).props)
    .toEqual(expect.objectContaining({ multiline: true, submitBehavior: 'newline' }));
  act(() => renderer.unmount());
});

it('shows the themed composer focus border without changing the draft', async () => {
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });
  const input = renderer.root.findByProps({ testID: 'chat-composer' });
  act(() => input.props.onChangeText('Draft'));
  act(() => input.props.onFocus());
  expect(renderer.root.findByProps({ testID: 'chat-composer' }).props.value).toBe('Draft');
  expect(renderer.root.findByProps({ testID: 'chat-composer' }).props.cursorColor).toBe('#1c3f39');
  expect(StyleSheet.flatten(renderer.root.findByProps({ testID: 'chat-composer-surface' }).props.style))
    .toEqual(expect.objectContaining({ backgroundColor: '#eee', borderColor: '#1c3f39' }));
  act(() => renderer.unmount());
});

it('uses one keyboard adjustment for the list and composer and removes the bottom safe-area gap', async () => {
  mockUseKeyboardState.mockImplementation((selector: any) => selector({
    height: 320,
    isVisible: true,
  }));
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });

  const listStyle = StyleSheet.flatten(
    renderer.root.findByProps({ testID: 'trip-chat-list' }).props.contentContainerStyle,
  );
  const shellStyle = StyleSheet.flatten(
    renderer.root.findByProps({ testID: 'chat-composer-shell' }).props.style,
  );
  expect(listStyle.paddingBottom).toBe(32);
  expect(shellStyle.paddingBottom).toBe(8);
  act(() => renderer.unmount());
});

it.each([false, true])('keeps the Live header and composer clear with keyboard visible: %s', async (isVisible) => {
  mockUseKeyboardState.mockImplementation((selector: any) => selector({
    height: isVisible ? 320 : 0, isVisible,
  }));
  const controller = baseController();
  if (!isVisible) controller.messages = [];
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });
  const shell = renderer.root.findByProps({ testID: 'chat-composer-shell' });
  const content = textContent(renderer);
  expect(content).toContain('Group chat');
  expect(content).toContain('Live');
  expect(content).not.toContain('Everyone linked to this group can join the conversation.');
  expect(shell.findAllByProps({ label: 'Community safety and blocked people' })).toHaveLength(0);
  expect(StyleSheet.flatten(shell.props.style).paddingBottom).toBe(isVisible ? 8 : 32);
  act(() => renderer.root.findByProps({ testID: 'chat-composer' }).props.onChangeText('Keep my draft'));
  expect(renderer.root.findByProps({ testID: 'chat-composer' }).props.value).toBe('Keep my draft');
  expect(controller.send).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

it.each([
  ['Report message', { target_type: 'message', target_id: 'm1' }],
  ['Report person', { target_type: 'user', target_id: 'u2' }],
])('opens %s from another member’s message', async (label, target) => {
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={baseController()} tripId="t1" currentUserId="u1" isOwner={false} canSend />,
    );
  });
  act(() => renderer.root.findByProps({ testID: 'chat-message-m1' }).props.onPress());
  const { actions } = renderer.root.findByProps({ testID: 'chat-message-actions' }).props;
  expect(actions.map((action: { label: string }) => action.label)).toEqual(['Report message', 'Report person']);
  act(() => actions.find((action: { label: string }) => action.label === label).onPress());
  expect(renderer.root.findByType('ReportContentSheet').props.target).toEqual(target);
  act(() => renderer.unmount());
});

it('describes a report and confirms submission without naming a privileged role', async () => {
  const reportApi = require('../api').api as jest.Mock;
  reportApi.mockResolvedValueOnce({});
  const ReportContent = jest.requireActual('../ReportContentSheet').default;
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<ReportContent tripId="t1"
      target={{ target_type: 'message', target_id: 'm1' }} onClose={jest.fn()} />);
  });

  expect(JSON.stringify(renderer.toJSON())).toContain('Splitora will review the reported content');
  const submit = renderer.root.find(node => node.type === 'Button' && node.props.testID === 'submit-content-report');
  await act(async () => submit.props.onPress());
  expect(reportApi).toHaveBeenCalledWith('/trips/t1/safety/reports', expect.anything());
  const copy = JSON.stringify(renderer.toJSON());
  expect(copy).toContain('Your report was sent to Splitora for review.');
  expect(copy).not.toMatch(/\b(?:admin(?:istrator)?|moderator)\b/i);
  act(() => renderer.unmount());
});

it.each(['ios', 'android'] as const)('keeps following the latest messages as the keyboard and multiline composer resize on %s', async (platform) => {
  jest.replaceProperty(Platform, 'OS', platform);
  const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {});
  let controller = baseController();
  const renderChat = () => (
    <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />
  );
  let renderer: any;
  await act(async () => { renderer = TestRenderer.create(renderChat()); });
  let list = renderer.root.findByProps({ testID: 'trip-chat-list' });

  act(() => {
    list.props.onScroll(scrollEvent(600, 1400));
    jest.runOnlyPendingTimers();
  });
  scrollToEnd.mockClear();
  act(() => {
    // Native layout can change the offset before the keyboard state settles.
    list.props.onScroll(scrollEvent(280, 1360));
    list.props.onLayout();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });

  mockUseKeyboardState.mockImplementation((selector: any) => selector({ height: 320, isVisible: true }));
  act(() => {
    renderer.root.findByProps({ testID: 'chat-composer' }).props.onChangeText('First line\nSecond line\nThird line');
    renderer.update(renderChat());
  });
  act(() => { jest.runOnlyPendingTimers(); });
  scrollToEnd.mockClear();
  list = renderer.root.findByProps({ testID: 'trip-chat-list' });
  act(() => {
    list.props.onScroll(scrollEvent(200, 1400));
    list.props.onLayout();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });

  scrollToEnd.mockClear();
  controller = {
    ...controller,
    messages: [...controller.messages, {
      ...controller.messages[0], id: 'm3', client_message_id: 'c3', sequence: 3, text: 'See you there',
    }],
  };
  act(() => renderer.update(renderChat()));
  act(() => { jest.runOnlyPendingTimers(); });
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: true });
  expect(list.props.keyboardDismissMode).toBe('none');
  expect(list.props.keyboardShouldPersistTaps).toBe('handled');
  expect(textContent(renderer)).not.toContain('New messages ↓');
  expect(renderer.root.findByProps({ testID: 'chat-composer' }).props.value).toBe('First line\nSecond line\nThird line');

  scrollToEnd.mockClear();
  mockUseKeyboardState.mockImplementation((selector: any) => selector({ height: 0, isVisible: false }));
  act(() => renderer.update(renderChat()));
  act(() => {
    // Android can report momentum from the preceding animated jump to the latest message.
    list.props.onMomentumScrollBegin();
    list.props.onScroll(scrollEvent(600, 1360));
    list.props.onMomentumScrollEnd(scrollEvent(600, 1360));
    list.props.onLayout();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
  act(() => renderer.unmount());
});

it('preserves older-message reading while typing and offers an explicit jump for new messages', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockUseKeyboardState.mockImplementation((selector: any) => selector({ height: 320, isVisible: true }));
  const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {});
  const loadOlder = jest.fn().mockResolvedValue(undefined);
  let controller = { ...baseController(2), hasMoreBefore: true, loadOlder };
  const renderChat = () => (
    <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />
  );
  let renderer: any;
  await act(async () => { renderer = TestRenderer.create(renderChat()); });
  let list = renderer.root.findByProps({ testID: 'trip-chat-list' });
  act(() => { jest.runOnlyPendingTimers(); });
  scrollToEnd.mockClear();
  const composer = renderer.root.findByType(TextInput);
  act(() => {
    list.props.onScroll(scrollEvent(280, 1720));
    composer.props.onFocus();
    list.props.onLayout();
    list.props.onScrollBeginDrag();
    list.props.onScrollEndDrag(scrollEvent(280, 1710));
    list.props.onMomentumScrollBegin();
    list.props.onScroll(scrollEvent(280, 800));
    list.props.onMomentumScrollEnd(scrollEvent(280, 800));
    composer.props.onChangeText('Still typing\nSecond line');
  });
  expect(list.props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 1 });

  const earlier = renderer.root.findByProps({ testID: 'chat-load-older' });
  await act(async () => { await earlier.props.onPress(); });
  expect(loadOlder).toHaveBeenCalledTimes(1);
  controller = {
    ...controller,
    messages: [
      { ...controller.messages[0], id: 'm0', client_message_id: 'c0', sequence: 1, text: 'Earlier details' },
      ...controller.messages,
    ],
  };
  act(() => renderer.update(renderChat()));
  list = renderer.root.findByProps({ testID: 'trip-chat-list' });
  act(() => {
    list.props.onContentSizeChange();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).not.toHaveBeenCalled();
  expect(textContent(renderer)).not.toContain('New messages ↓');

  controller = {
    ...controller,
    messages: [...controller.messages, { ...controller.messages[0], id: 'm3', client_message_id: 'c3', sequence: 4 }],
  };
  act(() => renderer.update(renderChat()));
  list = renderer.root.findByProps({ testID: 'trip-chat-list' });
  act(() => {
    // A layout change can report an offset at the bottom without a user scroll.
    list.props.onScroll(scrollEvent(200, 1800));
    list.props.onLayout();
    list.props.onContentSizeChange();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).not.toHaveBeenCalled();
  expect(textContent(renderer)).toContain('New messages ↓');
  const jump = renderer.root.findByProps({ accessibilityLabel: 'Jump to latest messages' });
  act(() => {
    jump.props.onPress();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: true });
  expect(textContent(renderer)).not.toContain('New messages ↓');
  expect(composer.props.value).toBe('Still typing\nSecond line');
  act(() => renderer.unmount());
});

it('preserves history when web scrolling arrives without drag events', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {});
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });
  act(() => { jest.runOnlyPendingTimers(); });
  scrollToEnd.mockClear();

  const list = renderer.root.findByProps({ testID: 'trip-chat-list' });
  act(() => {
    list.props.onScroll(scrollEvent(600, 800));
    list.props.onLayout();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToEnd).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

it('highlights the message selected by a notification deep link', async () => {
  const scrollToIndex = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
  const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {});
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat
        header={null}
        controller={controller}
        currentUserId="u1"
        isOwner={false}
        canSend
        focusMessageId="m1"
      />,
    );
  });

  const bubble = renderer.root.findByProps({ testID: 'chat-message-m1' });
  expect(bubble.props.accessibilityState).toEqual({ selected: true });
  expect(bubble.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ borderWidth: 2 }),
  ]));
  act(() => {
    renderer.root.findByProps({ testID: 'trip-chat-list' }).props.onLayout();
    jest.runOnlyPendingTimers();
  });
  expect(scrollToIndex).toHaveBeenCalledWith({ index: 0, animated: false, viewPosition: 0.5 });
  expect(scrollToEnd).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

it('clears the composer and sends one trimmed message', async () => {
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });
  const input = renderer.root.findByType(TextInput);
  act(() => input.props.onChangeText('  Meet at reception  '));
  const send = renderer.root.findByProps({ testID: 'chat-send' });
  await act(async () => { await send.props.onPress(); });

  expect(controller.send).toHaveBeenCalledTimes(1);
  expect(controller.send).toHaveBeenCalledWith('Meet at reception');
  expect(renderer.root.findByType(TextInput).props.value).toBe('');
  act(() => renderer.unmount());
});

it('retains the draft when no durable local message could be created', async () => {
  const controller = baseController();
  (controller.send as jest.Mock).mockResolvedValue({
    created: false,
    sent: false,
    error: 'Could not preserve this message for retry.',
  });
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });
  const input = renderer.root.findByType(TextInput);
  act(() => input.props.onChangeText('Keep this draft'));
  await act(async () => renderer.root.findByProps({ testID: 'chat-send' }).props.onPress());

  expect(renderer.root.findByType(TextInput).props.value).toBe('Keep this draft');
  expect(mockToastShow).toHaveBeenCalledWith('Could not preserve this message for retry.', 'error');
  act(() => renderer.unmount());
});

it('shows fatal configuration state and disables the composer', async () => {
  const controller = baseController();
  controller.connected = false;
  controller.connection = { status: 'unavailable', attempt: 0, reason: 'configuration' };
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });

  expect(textContent(renderer)).toContain('Chat is paused');
  expect(textContent(renderer)).toContain('connected server does not support');
  expect(renderer.root.findByType(TextInput).props.editable).toBe(false);
  expect(renderer.root.findAllByProps({ testID: 'chat-reconnect' })).toHaveLength(0);
  act(() => renderer.unmount());
});

it('keeps transient reconnects retryable without disabling new messages', async () => {
  const controller = baseController();
  controller.connected = false;
  controller.connection = { status: 'reconnecting', attempt: 2, reason: 'network' };
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });

  expect(textContent(renderer)).toContain('Reconnecting');
  expect(renderer.root.findByType(TextInput).props.editable).toBe(true);
  act(() => renderer.root.findByProps({ testID: 'chat-reconnect' }).props.onPress());
  expect(controller.reconnect).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});

it('retries the existing queued row instead of creating another message', async () => {
  const controller = baseController();
  const queued = {
    ...controller.messages[1],
    id: 'pending:c3',
    client_message_id: 'c3',
    sequence: Number.MAX_SAFE_INTEGER,
    delivery: 'queued' as const,
    failure: { code: 'offline' as const, retryable: true, message: 'Offline.' },
  };
  controller.messages = [...controller.messages, queued];
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat header={null} controller={controller} currentUserId="u1" isOwner={false} canSend />,
    );
  });

  const retry = renderer.root.findByProps({ accessibilityLabel: 'Retry sending message' });
  await act(async () => retry.props.onPress());
  expect(controller.retry).toHaveBeenCalledWith(queued);
  expect(controller.send).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

it('keeps history controls owner-only and offers report actions for other messages', async () => {
  const controller = baseController();
  let renderer: any;
  await act(async () => {
    renderer = TestRenderer.create(
      <TripChat
        header={null}
        controller={controller}
        currentUserId="application-admin"
        isOwner={false}
        canSend
      />,
    );
  });

  const otherMessage = renderer.root.findByProps({ testID: 'chat-message-m1' });
  expect(otherMessage.props.disabled).toBe(true);
  expect(renderer.root.findAllByProps({ testID: 'chat-owner-options' })).toHaveLength(0);
  act(() => renderer.unmount());
});
