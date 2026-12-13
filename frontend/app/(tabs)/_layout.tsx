import React from 'react';
import { Tabs } from 'expo-router';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { useTheme } from '../../src/ThemeContext';
import { FONTS, TYPESCALE } from '../../src/theme';
import { Icon } from '../../src/ui';
import { IconName } from '../../src/ui/Icon';
import { tabBarMetrics } from '../../src/tabBarLayout';
import { useAuth } from '../../src/AuthContext';
import T from '../../src/T';

// Named so it carries a display name (lint) — the tab icon renderer.
function TabIcon({ name, color, focused, base = 24 }: { name: IconName; color: string; focused: boolean; base?: number }) {
  return <Icon name={name} color={color} size={focused ? base + 1 : base} strokeWidth={focused ? 2 : 1.75} />;
}

export default function TabsLayout() {
  const { user } = useAuth();
  const { colors, mode } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const barMetrics = tabBarMetrics(bottom, fontScale);

  // Crystal-glass tab bar (design_guidelines.json): a translucent surface fallback with a
  // BlurView over it, so it reads as frosted glass where blur is supported and still legible
  // where it isn't (e.g. some Android builds).
  const glassFallback = mode === 'dark' ? 'rgba(18,23,21,0.72)' : 'rgba(255,255,255,0.78)';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarBackground: () => (
          <BlurView
            tint={mode === 'dark' ? 'dark' : 'light'}
            intensity={Platform.OS === 'android' ? 0 : 50}
            style={StyleSheet.absoluteFill}
          />
        ),
        tabBarStyle: {
          flexShrink: 0,
          backgroundColor: glassFallback,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          paddingTop: barMetrics.paddingTop,
          paddingBottom: barMetrics.paddingBottom,
          height: barMetrics.height,
          elevation: 0,
        },
        // Keep the visible destinations evenly distributed across the bar width.
        tabBarItemStyle: { flex: 1 },
        tabBarLabel: ({ children, color }) => <T variant="caption" color={color}
          style={{ fontFamily: FONTS.bodySemibold, fontSize: TYPESCALE.xs,
            lineHeight: TYPESCALE.xs * 1.5, textAlign: 'center', maxWidth: '100%' }}>{children}</T>,
        tabBarLabelStyle: {
          fontFamily: FONTS.bodySemibold,
          fontSize: Platform.select({ web: TYPESCALE.base, default: TYPESCALE.xs }),
        },
        tabBarAllowFontScaling: true,
        // Tab pages render their own compact header inside Screen. Keeping the navigator header
        // here would reserve another status-bar/header-height band above the Screen safe area.
        headerShown: false,
      }}
    >
      <Tabs.Screen name="dashboard" options={{ title: 'Home', tabBarIcon: (p) => <TabIcon name="home" {...p} /> }} />
      <Tabs.Screen name="trips" options={{ title: 'Groups', tabBarIcon: (p) => <TabIcon name="briefcase" {...p} /> }} />
      <Tabs.Screen
        name="admin"
        options={{
          href: user?.is_super_admin === true ? undefined : null,
          title: user?.is_super_admin === true ? 'Admin' : 'Page unavailable',
          tabBarIcon: (p) => <TabIcon name="shield-check" {...p} />,
        }}
      />
      <Tabs.Screen name="reports" options={{ title: 'Reports', tabBarIcon: (p) => <TabIcon name="spreadsheet" {...p} /> }} />
      {/* Keep Profile routable from the header avatar while removing it from the tab bar. */}
      <Tabs.Screen name="profile" options={{ href: null, title: 'Profile' }} />
    </Tabs>
  );
}
