import React from 'react';
import {
  Modal, Platform, View, ScrollView, TouchableOpacity, StyleSheet, Pressable, TextInput, type StyleProp, type TextStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from './KeyboardController';
import { useTheme } from './ThemeContext';
import { SPACING, RADIUS } from './theme';
import T from './T';

export type ConfirmAction = {
  label: string;
  labelStyle?: StyleProp<TextStyle>;
  onPress: () => void;
  variant?: 'primary' | 'default' | 'cancel' | 'destructive';
  testID?: string;
  disabled?: boolean;
};

export type ConfirmTextInput = {
  value: string;
  onChangeText: (value: string) => void;
  label: string;
  placeholder?: string;
  editable?: boolean;
  testID?: string;
};

type Props = {
  visible: boolean;
  title: string;
  message?: React.ReactNode;
  actions: ConfirmAction[];
  onRequestClose?: () => void; // hardware back / scrim tap
  testID?: string;
  textInput?: ConfirmTextInput;
};

// Reusable theme-aware confirmation modal. Unlike the native Alert, every color comes from
// ThemeContext so it follows light/dark mode. Actions render as a vertical button stack.
export default function ConfirmModal({
  visible, title, message, actions, onRequestClose, testID, textInput,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const avoidKeyboard = Platform.OS === 'android' && !!textInput;

  const btnStyle = (variant: ConfirmAction['variant']) => {
    if (variant === 'primary') return { backgroundColor: colors.primary };
    if (variant === 'destructive') return { backgroundColor: colors.owing };
    if (variant === 'cancel') return { backgroundColor: 'transparent' };
    return { backgroundColor: colors.surfaceMuted };
  };
  const btnTextColor = (variant: ConfirmAction['variant']) => {
    if (variant === 'primary' || variant === 'destructive') return colors.primaryText;
    if (variant === 'cancel') return colors.textMuted;
    return colors.textMain;
  };

  const content = (
    <>
      <T variant="h3">{title}</T>
      {message ? <T muted style={{ marginTop: SPACING.sm, lineHeight: 20 }}>{message}</T> : null}
      {textInput ? (
        <View style={{ marginTop: SPACING.md }}>
          <T variant="label" muted style={{ marginBottom: SPACING.xs }}>{textInput.label}</T>
          <TextInput
            value={textInput.value}
            onChangeText={textInput.onChangeText}
            editable={textInput.editable}
            placeholder={textInput.placeholder}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={textInput.label}
            testID={textInput.testID}
            cursorColor={colors.primary}
            selectionColor={colors.primary + '55'}
            style={[
              styles.input,
              { color: colors.textMain, backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
          />
        </View>
      ) : null}
      <View style={{ marginTop: SPACING.lg, gap: SPACING.sm }}>
        {actions.map((a, i) => (
          <TouchableOpacity
            key={i}
            testID={a.testID}
            onPress={a.onPress}
            disabled={a.disabled}
            accessibilityRole="button"
            accessibilityState={{ disabled: !!a.disabled }}
            style={[styles.btn, btnStyle(a.variant), a.disabled && styles.disabled]}>
            <T color={btnTextColor(a.variant)} style={[{ fontWeight: '700' }, a.labelStyle]}>{a.label}</T>
          </TouchableOpacity>
        ))}
      </View>
    </>
  );

  const card = (
    <Pressable
      testID={testID}
      onPress={() => {}}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, avoidKeyboard && styles.shrink]}
    >
      {avoidKeyboard ? <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">{content}</ScrollView> : content}
    </Pressable>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onRequestClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Pressable
        style={[
          styles.scrim,
          {
            paddingTop: insets.top + SPACING.lg,
            paddingBottom: insets.bottom + SPACING.lg,
            paddingLeft: insets.left + SPACING.lg,
            paddingRight: insets.right + SPACING.lg,
          },
        ]}
        onPress={onRequestClose}
      >
        {avoidKeyboard ? (
          <KeyboardAvoidingView behavior="padding" automaticOffset pointerEvents="box-none" style={styles.positioner}>
            {card}
          </KeyboardAvoidingView>
        ) : card}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
  },
  card: { borderRadius: RADIUS.lg, borderWidth: 1, padding: SPACING.lg },
  positioner: { flex: 1, justifyContent: 'center' },
  shrink: { flexShrink: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  btn: { paddingVertical: 14, borderRadius: RADIUS.pill, alignItems: 'center' },
  disabled: { opacity: 0.45 },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
  },
});
