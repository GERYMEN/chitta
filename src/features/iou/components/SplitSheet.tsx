import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { BottomSheet, Button, Chip, showSnackbar } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { Transaction } from '../../../domain/transactions/transaction.types';
import { equalSplitAmounts, splitTotalForExpense } from '../../../domain/iou/iou.rules';
import { SplitShareInput } from '../../../domain/iou/iou.types';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { useRedacted } from '../../../shared/privacy/redaction';
import { useIouStore } from '../state/iouStore';
import { parseRupeesToMinor, SPLIT_ERROR_TEXT } from '../iouLabels';

interface Row {
  key: string;
  name: string;
  amount: string;
}

let rowSeq = 0;
const newRow = (name = ''): Row => ({ key: `r${rowSeq++}`, name, amount: '' });

/** Exact paise → "123.45" (no float: integer math only). */
function paiseToPlain(paise: number): string {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
}

/**
 * R10/R13 "Split" sheet for an APPROVED expense. Pick several people (tap a
 * chip or type a name), then either enter each amount OR tap "Split equally" to
 * divide the splittable amount in exact paise. "Include me" keeps your own
 * share so the others owe less. Your spend never changes — this only notes who
 * owes you.
 */
export function SplitSheet({
  visible,
  onClose,
  expense,
}: {
  visible: boolean;
  onClose: () => void;
  expense: Transaction;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  useRedacted();
  const people = useIouStore(state => state.people);
  const shares = useIouStore(state => state.shares);
  const splitExpense = useIouStore(state => state.splitExpense);
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [includeMe, setIncludeMe] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setRows([newRow()]);
      setIncludeMe(true);
      setError(null);
    }
  }, [visible]);

  const alreadyMinor = useMemo(() => splitTotalForExpense(shares, expense.id).minor, [shares, expense.id]);
  const leftMinor = Math.max(0, expense.amountMinor - alreadyMinor);

  const namedCount = rows.filter(r => r.name.trim() !== '').length;
  const perHeadPreview = useMemo(() => {
    const amounts = equalSplitAmounts(leftMinor, namedCount, includeMe);
    return amounts.length > 0 ? amounts[0] : null;
  }, [leftMinor, namedCount, includeMe]);

  function patchRow(key: string, patch: Partial<Row>) {
    setRows(current => current.map(row => (row.key === key ? { ...row, ...patch } : row)));
    setError(null);
  }

  function togglePerson(name: string) {
    setError(null);
    setRows(current => {
      const has = current.find(r => r.name.trim().toLowerCase() === name.toLowerCase());
      if (has) return current.filter(r => r.key !== has.key);
      // Reuse an empty row before appending a new one.
      const empty = current.find(r => r.name.trim() === '');
      if (empty) return current.map(r => (r.key === empty.key ? { ...r, name } : r));
      return [...current, newRow(name)];
    });
  }

  function splitEqually() {
    const named = rows.filter(r => r.name.trim() !== '');
    if (named.length === 0) {
      setError(SPLIT_ERROR_TEXT['no-person']);
      return;
    }
    const amounts = equalSplitAmounts(leftMinor, named.length, includeMe);
    if (amounts.length === 0 || amounts.some(a => a <= 0)) {
      setError(SPLIT_ERROR_TEXT['amount-not-positive']);
      return;
    }
    let i = 0;
    setRows(current =>
      current.map(r => (r.name.trim() !== '' ? { ...r, amount: paiseToPlain(amounts[i++]) } : r)),
    );
    setError(null);
  }

  async function onSave() {
    const named = rows.filter(r => r.name.trim() !== '');
    if (named.length === 0) {
      setError(SPLIT_ERROR_TEXT['no-person']);
      return;
    }
    const inputs: SplitShareInput[] = named.map(r => ({
      personId: null,
      newName: r.name,
      amountMinor: parseRupeesToMinor(r.amount) ?? Number.NaN,
    }));
    if (inputs.some(input => Number.isNaN(input.amountMinor))) {
      setError(SPLIT_ERROR_TEXT['amount-not-whole']);
      return;
    }
    const failure = await splitExpense(expense, inputs);
    if (failure) {
      setError(SPLIT_ERROR_TEXT[failure]);
      return;
    }
    onClose();
    showSnackbar({ message: `Split saved · ${inputs.length} ${inputs.length === 1 ? 'person' : 'people'}` });
  }

  const selectedNames = new Set(rows.map(r => r.name.trim().toLowerCase()).filter(Boolean));

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Split this expense</Text>
      <Text style={styles.body}>
        Note who owes you. Your spend stays {formatRupeesFromMinor(expense.amountMinor)}; up to{' '}
        {formatRupeesFromMinor(leftMinor)} can be split.
      </Text>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
        {rows.map((row, index) => (
          <View key={row.key} style={styles.row}>
            <TextInput
              style={[styles.input, styles.nameInput]}
              value={row.name}
              onChangeText={name => patchRow(row.key, { name })}
              placeholder="Person's name"
              placeholderTextColor={c.outline}
              accessibilityLabel={`Person ${index + 1} name`}
              testID={`split-name-${index}`}
            />
            <TextInput
              style={[styles.input, styles.amountInput]}
              value={row.amount}
              onChangeText={amount => patchRow(row.key, { amount })}
              placeholder="₹ amount"
              placeholderTextColor={c.outline}
              keyboardType="decimal-pad"
              accessibilityLabel={`Person ${index + 1} amount in rupees`}
              testID={`split-amount-${index}`}
            />
          </View>
        ))}

        {people.length > 0 ? (
          <View style={styles.chips}>
            {people.slice(0, 12).map(person => {
              const on = selectedNames.has(person.name.trim().toLowerCase());
              return (
                <Pressable
                  key={person.id}
                  onPress={() => togglePerson(person.name)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${on ? 'Remove' : 'Add'} ${person.name}`}
                  style={styles.chipTouch}>
                  <Chip label={person.name} tone={on ? 'active' : 'neutral'} />
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <Button
          label="Add another person"
          variant="ghost"
          onPress={() => setRows(current => [...current, newRow()])}
          testID="split-add-person"
        />

        {/* Include me + split equally */}
        <Pressable
          onPress={() => setIncludeMe(v => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: includeMe }}
          style={styles.includeRow}
          testID="split-include-me">
          <View style={[styles.checkbox, includeMe && styles.checkboxOn]}>
            {includeMe ? <Icon name="check" size={14} color={c.onObsidian} /> : null}
          </View>
          <View style={styles.includeText}>
            <Text style={styles.includeTitle}>Include me in the split</Text>
            <Text style={styles.includeSub}>You keep your share; the others owe the rest</Text>
          </View>
        </Pressable>

        {perHeadPreview != null ? (
          <Text style={styles.preview} testID="split-equal-preview">
            Split equally · {formatRupeesFromMinor(perHeadPreview)} each
            {includeMe ? ` (you + ${namedCount})` : ''}
          </Text>
        ) : null}

        <Button
          label="Split equally"
          variant="ghost"
          onPress={splitEqually}
          icon={<Icon name="scale-balance" size={18} color={c.onSurface} />}
          testID="split-equally"
          style={styles.equally}
        />

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="polite" testID="split-error">
            {error}
          </Text>
        ) : null}
        <Button label="Save split" variant="brand" onPress={onSave} testID="split-save" style={styles.save} />
      </ScrollView>
    </BottomSheet>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    title: { ...typography.headlineSm, fontSize: 18, color: c.onSurface },
    body: { ...typography.bodyMd, color: c.outline, marginBottom: spacing.sm },
    scroll: { maxHeight: 460 },
    row: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
    input: {
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      minHeight: 48,
      ...typography.bodyLg,
      color: c.onSurface,
    },
    nameInput: { flex: 2 },
    amountInput: { flex: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
    chipTouch: { minHeight: 48, justifyContent: 'center' },
    includeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.sm,
      minHeight: 48,
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: radii.sm,
      borderWidth: 2,
      borderColor: c.outlineVariant,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: c.primaryContainer, borderColor: c.primaryContainer },
    includeText: { flex: 1, minWidth: 0 },
    includeTitle: { ...typography.bodyLg, fontWeight: '600', color: c.onSurface },
    includeSub: { ...typography.labelMd, fontWeight: '500', color: c.outline },
    preview: { ...typography.labelLg, color: c.approvedFg, marginTop: spacing.xs },
    equally: { marginTop: spacing.xs },
    error: { ...typography.bodyMd, color: c.error, marginTop: spacing.sm },
    save: { marginTop: spacing.sm },
  });
