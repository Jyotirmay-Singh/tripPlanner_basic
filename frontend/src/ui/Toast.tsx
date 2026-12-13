import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../ThemeContext';
import { COMPONENT_SIZE, CONTENT_MAX_WIDTH, SPACING, RADIUS, SHADOW, MOTION } from '../theme';
import T from '../T';
import Icon, { IconName } from './Icon';
import IconButton from './IconButton';

export type ToastType = 'success' | 'error' | 'info';
type Toast = { id: number; message: string; type: ToastType; durationMs: number };

type Ctx = { show: (message: string, type?: ToastType, durationMs?: number) => void };
const ToastCtx = createContext<Ctx>({ show: () => {} });
export const useToast = () => useContext(ToastCtx);

const ICONS: Record<ToastType, IconName> = { success: 'check-circle', error: 'alert', info: 'info' };
const PREVIEW_LINES = 3;

function ToastMessage({ toast, maxHeight, onDismiss }: {
  toast: Toast;
  maxHeight: number;
  onDismiss: (id: number) => void;
}) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [fullHeight, setFullHeight] = useState<number>();
  const [previewHeight, setPreviewHeight] = useState<number>();
  const measured = fullHeight !== undefined && previewHeight !== undefined;
  const overflows = measured && (fullHeight > previewHeight + 1 || fullHeight > maxHeight);

  useEffect(() => {
    if (!measured || overflows) return;
    const timer = setTimeout(() => onDismiss(toast.id), toast.durationMs);
    return () => clearTimeout(timer);
  }, [measured, overflows, onDismiss, toast]);

  const showExpanded = overflows && expanded;
  return (
    <View style={styles.message}>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        style={styles.measurement}
      >
        <T onLayout={event => setFullHeight(event.nativeEvent.layout.height)} testID="toast-full-measure">
          {toast.message}
        </T>
        <T numberOfLines={PREVIEW_LINES} onLayout={event => setPreviewHeight(event.nativeEvent.layout.height)} testID="toast-preview-measure">
          {toast.message}
        </T>
      </View>
      {showExpanded ? (
        <ScrollView
          style={[styles.fullMessage, { maxHeight }]}
          nestedScrollEnabled
          tabIndex={fullHeight > maxHeight ? 0 : undefined}
          accessibilityLabel="Full notification"
          testID="toast-full-message"
        >
          <T>{toast.message}</T>
        </ScrollView>
      ) : (
        <View style={{ maxHeight, overflow: 'hidden' }}>
          <T numberOfLines={PREVIEW_LINES} testID="toast-preview">{toast.message}</T>
        </View>
      )}
      {overflows && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showExpanded }}
          aria-expanded={showExpanded}
          onPress={() => setExpanded(!showExpanded)}
          style={styles.toggle}
          testID="toast-expand"
        >
          <T color={colors.primary}>{showExpanded ? 'Show less' : 'Show more'}</T>
          <View style={showExpanded && styles.chevronExpanded}>
            <Icon name="chevron-down" size={16} color={colors.primary} />
          </View>
        </Pressable>
      )}
    </View>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const [toast, setToast] = useState<Toast | null>(null);
  const nextId = useRef(0);
  const activeId = useRef<number | null>(null);
  const translateY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const animation = useRef<Animated.CompositeAnimation | null>(null);

  const dismiss = useCallback((id: number) => {
    if (activeId.current !== id) return;
    activeId.current = null;
    animation.current?.stop();
    const exit = Animated.parallel([
      Animated.timing(translateY, { toValue: -120, duration: MOTION.base, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(opacity, { toValue: 0, duration: MOTION.base, useNativeDriver: Platform.OS !== 'web' }),
    ]);
    animation.current = exit;
    exit.start(({ finished }) => {
      if (animation.current === exit) animation.current = null;
      if (finished) setToast(current => current?.id === id ? null : current);
    });
  }, [translateY, opacity]);

  const show = useCallback((message: string, type: ToastType = 'info', durationMs = 3200) => {
    const id = ++nextId.current;
    activeId.current = id;
    animation.current?.stop();
    setToast({ id, message, type, durationMs });
    translateY.setValue(-120);
    opacity.setValue(0);
    const enter = Animated.parallel([
      Animated.spring(translateY, { toValue: 0, useNativeDriver: Platform.OS !== 'web', damping: 18, stiffness: 200 }),
      Animated.timing(opacity, { toValue: 1, duration: MOTION.base, useNativeDriver: Platform.OS !== 'web' }),
    ]);
    animation.current = enter;
    enter.start(() => {
      if (animation.current === enter) animation.current = null;
    });
  }, [translateY, opacity]);
  const context = useMemo(() => ({ show }), [show]);

  useEffect(() => () => {
    activeId.current = null;
    animation.current?.stop();
  }, []);

  const accent = toast
    ? toast.type === 'success' ? colors.success : toast.type === 'error' ? colors.danger : colors.primary
    : colors.primary;

  return (
    <ToastCtx.Provider value={context}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={[styles.overlay, {
          paddingTop: insets.top + SPACING.sm,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }]}>
          <Animated.View
            accessibilityLiveRegion="polite"
            aria-live="polite"
            style={[
              styles.toast, SHADOW.card,
              {
                width: Math.max(0, Math.min(width - insets.left - insets.right - SPACING.lg * 2, CONTENT_MAX_WIDTH)),
                backgroundColor: colors.surface, borderColor: colors.border, opacity, transform: [{ translateY }],
              },
            ]}
          >
            <View style={[styles.dot, { backgroundColor: accent + '22' }]}>
              <Icon name={ICONS[toast.type]} size={18} color={accent} />
            </View>
            <ToastMessage
              key={toast.id}
              toast={toast}
              maxHeight={Math.max(1, height - insets.top - insets.bottom - COMPONENT_SIZE.minTouchTarget - SPACING.xl * 2)}
              onDismiss={dismiss}
            />
            <IconButton
              name="close"
              onPress={() => dismiss(toast.id)}
              accessibilityLabel="Dismiss notification"
              variant="plain"
              size={18}
              color={colors.textMuted}
              testID="toast-dismiss"
              style={styles.close}
            />
          </Animated.View>
        </View>
      ) : null}
    </ToastCtx.Provider>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center' },
  toast: {
    flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md, borderWidth: 1,
  },
  message: { flex: 1, minWidth: 0 },
  fullMessage: { flexGrow: 0 },
  measurement: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
  toggle: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: SPACING.xs,
    minHeight: COMPONENT_SIZE.minTouchTarget,
  },
  chevronExpanded: { transform: [{ rotate: '180deg' }] },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  // The reused IconButton keeps a full 44px touch target; negative margins let that box overlap
  // the toast's padding so the ✕ aligns to the right edge without growing the toast's height.
  close: { marginVertical: -SPACING.sm, marginRight: -SPACING.xs },
});
