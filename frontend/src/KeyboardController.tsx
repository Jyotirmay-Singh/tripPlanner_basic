import React from 'react';
import { Platform, type ViewProps } from 'react-native';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import {
  KeyboardAwareScrollView as NativeKeyboardAwareScrollView,
  KeyboardAvoidingView as NativeKeyboardAvoidingView,
  KeyboardStickyView as NativeKeyboardStickyView,
  KeyboardController,
  KeyboardProvider,
  useKeyboardState,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller';

export type {
  KeyboardAwareScrollViewProps,
  KeyboardAwareScrollViewRef,
  KeyboardAvoidingViewProps,
  KeyboardStickyViewProps,
} from 'react-native-keyboard-controller';

export const KeyboardAwareScrollView = NativeKeyboardAwareScrollView;
export const KeyboardAvoidingView = NativeKeyboardAvoidingView;
export const KeyboardStickyView = NativeKeyboardStickyView;

function AndroidKeyboardViewport({ children, style, ...props }: React.PropsWithChildren<ViewProps>) {
  const { height } = useReanimatedKeyboardAnimation();
  const keyboardPadding = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -height.value) }));

  return <Reanimated.View {...props} style={[style, keyboardPadding]}>{children}</Reanimated.View>;
}

/** For a viewport that reaches the bottom of the Android edge-to-edge window. */
export function KeyboardViewport(props: React.PropsWithChildren<ViewProps>) {
  // The provider reports the full IME inset and keeps the Android content edge-to-edge.
  // Apply that inset directly so a window-position measurement cannot leave the footer covered.
  return Platform.OS === 'android'
    ? <AndroidKeyboardViewport {...props} />
    : <KeyboardAvoidingView {...props} behavior="padding" automaticOffset />;
}

/** A small platform seam for UI that needs stable, post-inset keyboard geometry. */
export function useAppKeyboardState() {
  return useKeyboardState(({ height, isVisible }) => ({
    height: Math.max(0, Number(height) || 0),
    isVisible,
  }));
}

/**
 * Keyboard Controller needs to know that both Android system bars are translucent in this app.
 * preserveEdgeToEdge prevents a temporary opt-out while the keyboard is animating.
 */
export function AppKeyboardProvider({ children }: React.PropsWithChildren) {
  return (
    <KeyboardProvider
      statusBarTranslucent
      navigationBarTranslucent
      preserveEdgeToEdge
    >
      {children}
    </KeyboardProvider>
  );
}

export function focusNextInput() {
  KeyboardController.setFocusTo('next');
}
