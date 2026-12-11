import React from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import T from './T';
import { SPACING } from './theme';
import { SUPPORT_EMAIL } from './communitySafety';

const LEGAL_LINKS = [
  { path: '/privacy', label: 'Privacy', testID: 'legal-privacy' },
  { path: '/terms', label: 'Terms', testID: 'legal-terms' },
] as const;

export default function LegalLinks() {
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm }}>
      {LEGAL_LINKS.map(({ path, label, testID }) => (
        <Pressable key={path} accessibilityRole="link" testID={testID}
          onPress={() => router.push(path)} style={{ minHeight: 44, justifyContent: 'center', padding: 4 }}>
          <T variant="caption" style={{ textDecorationLine: 'underline' }}>
            {label}
          </T>
        </Pressable>
      ))}
      <Pressable accessibilityRole="link" accessibilityLabel={`Contact ${SUPPORT_EMAIL}`}
        onPress={() => { void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {}); }}
        style={{ minHeight: 44, justifyContent: 'center', padding: 4 }}>
        <T variant="caption" style={{ textDecorationLine: 'underline' }}>Support</T>
      </Pressable>
    </View>
  );
}
