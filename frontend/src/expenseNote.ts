export const EXPENSE_NOTE_LIMIT = 149;
export const EXPENSE_NOTE_LENGTH_ERROR = `Use ${EXPENSE_NOTE_LIMIT} characters or fewer.`;

export function normalizeExpenseNote(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null;
}

export function expenseNoteLength(note: string | null): number {
  return note ? Array.from(note).length : 0;
}
