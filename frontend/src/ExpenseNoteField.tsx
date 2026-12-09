import React, { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import T from './T';
import { useTheme } from './ThemeContext';
import Button from './ui/Button';
import Input from './ui/Input';
import { CONTROL, SPACING } from './theme';
import {
  EXPENSE_NOTE_LENGTH_ERROR, EXPENSE_NOTE_LIMIT, expenseNoteLength, normalizeExpenseNote,
} from './expenseNote';

type Props = {
  value: string;
  onChangeText: (value: string) => void;
  initiallyExpanded?: boolean;
  testID: string;
};

export default function ExpenseNoteField({ value, onChangeText, initiallyExpanded, testID }: Props) {
  const [opened, setOpened] = useState(false);
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  if (!opened && !initiallyExpanded && !value) {
    return (
      <View style={styles.addNote}>
        <Button label="Add a note" icon="plus" size="sm" variant="ghost"
          style={styles.addButton} onPress={() => setOpened(true)} testID={`${testID}-add`} />
      </View>
    );
  }

  const count = expenseNoteLength(normalizeExpenseNote(value));
  const overLimit = count > EXPENSE_NOTE_LIMIT;
  const lines = count > 100 ? 6 : count > 60 ? 4 : 2;
  const lineHeight = 22;
  const minHeight = CONTROL.paddingY * 2 + lines * Math.ceil(lineHeight * Math.max(1, fontScale));
  return (
    <View style={styles.field}>
      <Input label="Note (optional)" testID={testID} value={value} onChangeText={onChangeText}
        accessibilityHint={`Up to ${EXPENSE_NOTE_LIMIT} characters.`}
        autoFocus={opened} autoCapitalize="sentences" multiline numberOfLines={lines}
        textAlignVertical="top" style={{ lineHeight, minHeight }}
        error={overLimit ? EXPENSE_NOTE_LENGTH_ERROR : null} errorTestID={`${testID}-error`} />
      <T variant="caption" color={overLimit ? colors.danger : colors.textMuted} style={styles.counter}
        accessibilityLabel={`${count} of ${EXPENSE_NOTE_LIMIT} characters`} testID={`${testID}-count`}>
        {`${count}/${EXPENSE_NOTE_LIMIT}`}
      </T>
    </View>
  );
}

export function ExpenseNoteText({ value, testID }: { value: unknown; testID: string }) {
  const note = normalizeExpenseNote(value);
  return note === null ? null : (
    <View style={styles.savedNote}>
      <T variant="caption" muted>Note</T>
      <T testID={testID}>{note}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  addNote: { alignSelf: 'flex-start', marginVertical: -SPACING.sm },
  addButton: { paddingHorizontal: SPACING.xs },
  field: { gap: SPACING.xs },
  counter: { textAlign: 'right' },
  savedNote: { marginTop: SPACING.sm },
});
