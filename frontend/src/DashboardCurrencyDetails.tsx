import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { DashboardCurrencyBalance } from './dashboardBalances';
import { formatMoney } from './format';
import T from './T';
import { SPACING } from './theme';
import { useTheme } from './ThemeContext';
import { Button, Card, Icon, IconButton, Screen } from './ui';

type Props = {
  currencies: DashboardCurrencyBalance[];
  saved: boolean;
  refreshing: boolean;
  onRetry: () => void;
  onClose: () => void;
  onOpenGroup: (id: string) => void;
};

const currencySections = [
  { title: 'You owe', includes: (balance: number | null) => balance !== null && balance < 0 },
  { title: 'You’re owed', includes: (balance: number | null) => balance !== null && balance > 0 },
  { title: 'Zero net', includes: (balance: number | null) => balance === 0 },
  { title: 'Balance unavailable', includes: (balance: number | null) => balance === null },
];

export default function DashboardCurrencyDetails({
  currencies, saved, refreshing, onRetry, onClose, onOpenGroup,
}: Props) {
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const selected = currencies.find((item) => item.currency === selectedCode);
  const goBack = selected ? () => setSelectedCode(null) : onClose;
  const unavailable = selected
    ? selected.balance === null : currencies.some((item) => item.balance === null);

  useEffect(() => {
    if (selectedCode && !selected) setSelectedCode(null);
  }, [selectedCode, selected]);

  return (
    <Modal visible onRequestClose={goBack}>
      <Screen scroll={false} edges={['top', 'left', 'right', 'bottom']}
        contentStyle={styles.screen} testID="dash-currency-details">
        <View style={styles.header}>
          <IconButton name="chevron-left" accessibilityLabel={selected ? 'Back to other currencies' : 'Back to Home'}
            onPress={goBack} testID="dash-currency-back" />
          <T variant="h1" accessibilityRole="header" style={styles.title}>
            {selected?.currency ?? 'Other currencies'}
          </T>
        </View>
        <ScrollView key={selected?.currency ?? 'currencies'} contentContainerStyle={styles.scrollContent}>
          {saved && <T variant="caption" muted>Showing saved balances</T>}
          {selected ? (
            <>
              <T variant="h3" accessibilityRole="header">Group balances</T>
              <Card padding="none">
                {selected.groups.map((group, index) => (
                  <BalanceRow key={group.id} title={group.name} currency={selected.currency} balance={group.balance}
                    first={index === 0} showSign testID={`dash-currency-group-${group.id}`}
                    onPress={() => onOpenGroup(group.id)} />
                ))}
              </Card>
            </>
          ) : currencySections.map(({ title, includes }) => {
            const rows = currencies.filter(({ balance }) => includes(balance));
            if (!rows.length) return null;
            return (
              <View key={title} style={styles.section}>
                <T variant="h3" accessibilityRole="header">{title}</T>
                <Card padding="none">
                  {rows.map(({ currency, balance }, index) => (
                    <BalanceRow key={currency} title={currency} currency={currency} balance={balance}
                      first={index === 0} testID={`dash-currency-row-${currency}`}
                      onPress={() => setSelectedCode(currency)} />
                  ))}
                </Card>
              </View>
            );
          })}
          {unavailable && (
            <View style={styles.section}>
              <T muted>Refresh to see your confirmed balances.</T>
              <Button label="Retry" icon="refresh" onPress={onRetry} loading={refreshing} testID="dash-currency-retry" />
            </View>
          )}
        </ScrollView>
      </Screen>
    </Modal>
  );
}

function BalanceRow({ title, currency, balance, first, showSign, testID, onPress }: {
  title: string;
  currency: string;
  balance: number | null;
  first: boolean;
  showSign?: boolean;
  testID: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width <= 360 || fontScale >= 1.3;
  const direction = balance === null ? 'Balance unavailable'
    : balance === 0 ? 'Zero net' : balance < 0 ? 'You owe' : 'You’re owed';
  const amount = balance === null ? '—' : formatMoney(showSign ? balance : Math.abs(balance), {
    signed: showSign && balance > 0,
  });
  const amountColor = balance === null || balance === 0 ? colors.textMuted
    : balance < 0 ? colors.danger : colors.success;
  const amountLabel = balance === null ? '' : formatMoney(Math.abs(balance), { currency, currencyDisplay: 'code' });

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${direction} ${amountLabel}`.trim()}
      onPress={onPress} testID={testID} style={({ pressed }) => [
        styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
        pressed && styles.pressed,
      ]}>
      <View style={[styles.rowContents, stacked && styles.stacked]}>
        <T variant="h4" style={styles.rowTitle}>{title}</T>
        <T variant="money" color={amountColor} style={styles.amount}>{amount}</T>
      </View>
      <Icon name="chevron-right" color={colors.textMuted} size={16} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  title: { flex: 1 },
  scrollContent: { gap: SPACING.lg, paddingBottom: SPACING.md },
  section: { gap: SPACING.sm },
  row: {
    minHeight: 48, paddingVertical: SPACING.xs, paddingHorizontal: SPACING.md,
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
  },
  rowContents: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 0 },
  rowTitle: { flexShrink: 1, marginRight: 'auto' },
  amount: { flexShrink: 1, textAlign: 'right' },
  pressed: { opacity: 0.75 },
});
