/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import React from 'react';
import { AccessibilityInfo, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { KeyboardController, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      background: '#fff', surfaceMuted: '#f4f4f4', primary: '#173f39',
      primaryText: '#fff', textMain: '#111', textMuted: '#666', border: '#ddd',
      danger: '#c00',
    },
  }),
}));
jest.mock('../T', () => {
  const R = require('react');
  const RN = require('react-native');
  return { __esModule: true, default: (props: any) => R.createElement(RN.Text, props, props.children) };
});
jest.mock('../ui/Icon', () => {
  const R = require('react');
  return { __esModule: true, default: (props: any) => R.createElement('Icon', props) };
});

import ConfirmModal from '../ConfirmModal';
import { AppKeyboardProvider, KeyboardViewport } from '../KeyboardController';
import * as WebKeyboard from '../KeyboardController.web';
import Input, { focusAndAnnounceInputError } from '../ui/Input';
import Screen from '../ui/Screen';

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

it('configures the native provider for translucent edge-to-edge system bars', () => {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(
      <AppKeyboardProvider><View testID="content" /></AppKeyboardProvider>,
    );
  });

  const provider = renderer.root.findByType('KeyboardProvider' as any);
  expect(provider.props).toEqual(expect.objectContaining({
    statusBarTranslucent: true,
    navigationBarTranslucent: true,
    preserveEdgeToEdge: true,
  }));
});

it.each([0, 310])('uses the Android keyboard inset of %s for the whole viewport', (inset) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  (useReanimatedKeyboardAnimation as jest.Mock).mockReturnValueOnce({ height: { value: -inset } });
  let renderer!: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(<KeyboardViewport testID="keyboard-viewport"><View testID="composer" /></KeyboardViewport>);
  });
  const viewportStyles = renderer.root.findAll(node => node.props.testID === 'keyboard-viewport')
    .map(node => StyleSheet.flatten(node.props.style));
  expect(viewportStyles.some(style => style?.paddingBottom === inset)).toBe(true);
  expect(renderer.root.findAll(node => node.props.behavior === 'padding')).toHaveLength(0);
  act(() => renderer.unmount());
});

it('lets Android forms opt into keyboard scrolling while plain screens keep their scroll props', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  let renderer!: ReturnType<typeof TestRenderer.create>;
  const onRefresh = jest.fn();
  act(() => {
    renderer = TestRenderer.create(<Screen keyboardAware onRefresh={onRefresh}><Text>Form</Text></Screen>);
  });
  let scroll = renderer.root.findByType(ScrollView);
  expect(scroll.props.bottomOffset).toBeGreaterThan(0);
  expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
  expect(scroll.props.refreshControl.props.onRefresh).toBe(onRefresh);
  act(() => { renderer.update(<Screen><Text>Read-only</Text></Screen>); });
  scroll = renderer.root.findByType(ScrollView);
  expect(scroll.props.bottomOffset).toBeUndefined();
  act(() => renderer.unmount());
});

it('keeps an Android typed confirmation scrollable with its actions and close handler', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const close = jest.fn();
  const change = jest.fn();
  const actions = [{ label: 'Cancel', onPress: close, testID: 'cancel' }];
  const renderModal = (textInput?: React.ComponentProps<typeof ConfirmModal>['textInput']) => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 24, left: 0, right: 0, bottom: 24 } }}>
      <ConfirmModal visible title="Confirm" actions={actions} onRequestClose={close} textInput={textInput} />
    </SafeAreaProvider>
  );
  let renderer!: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(renderModal({ value: '', label: 'Type to confirm', onChangeText: change }));
  });
  const positioner = renderer.root.findAll(node => node.props.behavior === 'padding').at(-1)!;
  expect(positioner.props.automaticOffset).toBe(true);
  expect(positioner.props.pointerEvents).toBe('box-none');
  const body = positioner.findByType(ScrollView);
  act(() => body.findByType(TextInput).props.onChangeText('draft'));
  expect(change).toHaveBeenCalledWith('draft');
  expect(body.findAll(node => node.props.testID === 'cancel')).not.toHaveLength(0);
  act(() => renderer.root.findByType(Modal).props.onRequestClose());
  expect(close).toHaveBeenCalledTimes(1);
  act(() => { renderer.update(renderModal()); });
  expect(renderer.root.findAll(node => node.props.behavior === 'padding')).toHaveLength(0);
  act(() => renderer.unmount());
});

it('uses host-only fallbacks on web and does not leak native-only scroll props', () => {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(
      <WebKeyboard.AppKeyboardProvider>
        <WebKeyboard.KeyboardAwareScrollView
          mode="insets"
          bottomOffset={48}
          disableScrollOnKeyboardHide
          testID="web-scroll"
        >
          <Text>Web form</Text>
        </WebKeyboard.KeyboardAwareScrollView>
        <WebKeyboard.KeyboardStickyView
          enabled
          offset={{ closed: 0, opened: 24 }}
          testID="web-sticky"
        >
          <Text>Web composer</Text>
        </WebKeyboard.KeyboardStickyView>
        <WebKeyboard.KeyboardViewport testID="web-viewport"><Text>Chat</Text></WebKeyboard.KeyboardViewport>
      </WebKeyboard.AppKeyboardProvider>,
    );
  });

  const scroll = renderer.root.findByType(ScrollView);
  expect(scroll.props.testID).toBe('web-scroll');
  expect(scroll.props.mode).toBeUndefined();
  expect(scroll.props.bottomOffset).toBeUndefined();
  const sticky = renderer.root.findAllByType(View)
    .find((node: ReactTestInstance) => node.props.testID === 'web-sticky');
  expect(sticky).toBeTruthy();
  expect(sticky?.props.enabled).toBeUndefined();
  expect(sticky?.props.offset).toBeUndefined();
  expect(renderer.root.findAllByType(View).some((node: ReactTestInstance) => node.props.testID === 'web-viewport')).toBe(true);
  expect(WebKeyboard.useAppKeyboardState()).toEqual({ height: 0, isVisible: false });
  expect(renderer.root.findAllByType('KeyboardProvider' as any)).toHaveLength(0);
});

it('uses Next to traverse standard single-line fields and Done to blur final fields', () => {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(
      <View>
        <Input testID="first" label="First" />
        <Input testID="last" label="Last" returnKeyType="done" />
      </View>,
    );
  });

  const [first, last] = renderer.root.findAllByType(TextInput);
  expect(first.props.returnKeyType).toBe('next');
  expect(first.props.submitBehavior).toBe('submit');
  act(() => first.props.onSubmitEditing({ nativeEvent: { text: '' } }));
  expect(KeyboardController.setFocusTo).toHaveBeenCalledWith('next');
  expect(last.props.returnKeyType).toBe('done');
  expect(last.props.submitBehavior).toBe('blurAndSubmit');
});

it('focuses and announces a submit-time inline validation error', () => {
  const focus = jest.fn();
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => {});

  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(
      <Input
        testID="invalid-field"
        label="Email"
        error="Enter your email"
        errorTestID="invalid-field-error"
      />,
    );
  });

  const input = renderer.root.findByType(TextInput);
  expect(input.props.accessibilityState.invalid).toBe(true);
  expect(input.props.cursorColor).toBe('#173f39');
  const inlineError = renderer.root.findByProps({ testID: 'invalid-field-error' });
  expect(inlineError.props.accessibilityRole).toBe('alert');
  expect(inlineError.props.accessibilityLiveRegion).toBe('polite');
  focusAndAnnounceInputError({ focus }, 'Email', 'Enter your email');
  expect(focus).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith('Email: Enter your email');

  announce.mockRestore();
});

it('renders a label accessory while preserving the email input label', () => {
  const LabelAccessory = () => <Text>Info</Text>;
  let renderer: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(
      <Input label="Email" labelAccessory={<LabelAccessory />} />,
    );
  });

  expect(renderer!.root.findByType(TextInput).props.accessibilityLabel).toBe('Email');
  expect(renderer!.root.findByType(LabelAccessory)).toBeDefined();
});
