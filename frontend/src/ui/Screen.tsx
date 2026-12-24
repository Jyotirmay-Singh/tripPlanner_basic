import React from 'react';
import { Platform, ScrollView, View, RefreshControl, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from '../KeyboardController';
import { useTheme } from '../ThemeContext';
import { SPACING, CONTENT_MAX_WIDTH } from '../theme';

export type ScreenProps = {
  children: React.ReactNode;
  scroll?: boolean;
  keyboardAware?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
  gap?: number;
  testID?: string;
  fab?: React.ReactNode;
};

/**
 * Standard screen shell: a full themed background, explicit safe edges, standard gutter, and a
 * centered max-width column.
 */
export default function Screen({
  children, scroll = true, keyboardAware = false, refreshing, onRefresh, edges = ['top', 'left', 'right'], contentStyle,
  gap = SPACING.md, testID, fab,
}: ScreenProps) {
  const { colors } = useTheme();
  const avoidKeyboard = keyboardAware && Platform.OS === 'android';
  const ScrollContainer = avoidKeyboard ? KeyboardAwareScrollView : ScrollView;

  const inner = (
    <View style={[styles.column, { gap }, contentStyle]}>{children}</View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={edges} testID={testID}>
      {scroll ? (
        <ScrollContainer
          {...(avoidKeyboard ? { bottomOffset: SPACING.lg, disableScrollOnKeyboardHide: true } : {})}
          contentContainerStyle={{
            padding: SPACING.lg,
            alignItems: 'center',
          }}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
        >
          {inner}
        </ScrollContainer>
      ) : (
        <View style={{
          flex: 1,
          padding: SPACING.lg,
          alignItems: 'center',
        }}>{inner}</View>
      )}
      {/* Floating overlay (e.g. a FAB): sibling of the scroll content so it stays fixed while scrolling. */}
      {fab}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth: CONTENT_MAX_WIDTH },
});
