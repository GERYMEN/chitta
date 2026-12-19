import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { BottomSheet, Button, showSnackbar } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { IouDirection, IouShare } from '../../../domain/iou/iou.types';
import { ShareEditError } from '../../../domain/iou/iou.rules';
import { useIouStore } from '../state/iouStore';
import { parseRupeesToMinor, SPLIT_ERROR_TEXT } from '../iouLabels';

const EDIT_ERROR_TEXT: Record<ShareEditError | 'missing', string> = {
  ...SPLIT_ERROR_TEXT,
  'over-expense': 'The shares of this split would add up to more than the expense.',
  settled: 'This IOU is already settled.',
  'direction-locked': 'A split from an expense always means they owe you.',
  missing: 'This IOU was settled or removed meanwhile.',
};

function rupeesText(amountMinor: number): string {
  return amountMinor % 100 === 0 ? String(amountMinor / 100) : (amountMinor / 100).toFixed(2);
}

function fmtDue(d: Date): string {
  return `${d.getDate()} ${d.toLocaleDateString('en-IN', { month: 'short' })} ${d.getFullYear()}`;
}

/**
 * Edit an open IOU: amount, note and due date; a manual entry may also switch
 * direction (I owe them / they owe me). A split share keeps "they owe me" and
 * its split total stays within the expense. Saved with a 5 s Undo.
 */
export function EditIouSheet({ share, onClose }: { share: IouShare | null; onClose: () => void }) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const editShare = useIouStore(state => state.editShare);
  const [direction, setDirection] = useState<IouDirection>('lent');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [due, setDue] = useState<Date | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!share) return;
    setDirection(share.direction);
    setAmount(rupeesText(share.amountMinor));
    setNote(share.note ?? '');
    setDue(share.dueAt ? new Date(share.dueAt) : null);
    setShowPicker(false);
    setError(null);
    setSaving(false);
  }, [share]);

  const fromSplit = share?.sourceTransactionId != null;

  function onPickerChange(event: DateTimePickerEvent, date?: Date) {
    if (Platform.OS !== 'ios') setShowPicker(false);
    if (event.type === 'set' && date) setDue(date);
  }

  async function onSave() {
    if (!share || saving) return;
    const amountMinor = parseRupeesToMinor(amount);
    if (amountMinor == null) {
      setError(SPLIT_ERROR_TEXT['amount-not-whole']);
      return;
    }
    setSaving(true);
    const result = await editShare(share, {
      amountMinor,
      note,
      dueAt: due ? due.toISOString() : null,
      direction,
    });
    setSaving(false);
    if (typeof result === 'string') {
      setError(EDIT_ERROR_TEXT[result]);
      return;
    }
    onClose();
    const prior = result.prior;
    showSnackbar({
      message: 'IOU updated',
      actionLabel: 'Undo',
      onAction: () => {
        useIouStore
          .getState()
          .editShare(prior, {
            amountMinor: prior.amountMinor,
            note: prior.note,
            dueAt: prior.dueAt,
            direction: prior.direction,
          })
          .catch(() => undefined);
      },
    });
  }

  return (
    <BottomSheet visible={share != null} onClose={onClose}>
      <Text style={styles.title}>Edit IOU</Text>

      {fromSplit ? (
        <Text style={styles.hint}>From a split · they owe you</Text>
      ) : (
        <View style={styles.segment} accessibilityRole="radiogroup">
          {(['borrowed', 'lent'] as const).map(d => (
            <Pressable
              key={d}
              onPress={() => {
                setDirection(d);
                setError(null);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: direction === d }}
              style={[styles.segmentBtn, direction === d && styles.segmentBtnActive]}
              testID={`iou-edit-direction-${d}`}>
              <View style={[styles.segDot, { backgroundColor: d === 'lent' ? c.approvedFg : c.failedFg }]} />
              <Text style={[styles.segmentText, direction === d && styles.segmentTextActive]}>
                {d === 'borrowed' ? 'I owe them' : 'They owe me'}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <Text style={styles.label}>Amount</Text>
      <View style={styles.amountBox}>
        <Text style={styles.amountCurrency}>₹</Text>
        <TextInput
          style={styles.amountInput}
          value={amount}
          onChangeText={v => {
            setAmount(v);
            setError(null);
          }}
          placeholder="0"
          placeholderTextColor={c.outline}
          keyboardType="decimal-pad"
          accessibilityLabel="Amount in rupees"
          testID="iou-edit-amount"
        />
      </View>

      <Text style={styles.label}>Due date (optional)</Text>
      <View style={styles.dueRow}>
        <Pressable onPress={() => setShowPicker(true)} style={styles.dueBtn} accessibilityRole="button" testID="iou-edit-due">
          <Icon name="calendar-month-outline" size={18} color={c.outline} />
          <Text style={styles.dueText}>{due ? `Due ${fmtDue(due)}` : 'No due date'}</Text>
        </Pressable>
        {due ? (
          <Pressable
            onPress={() => setDue(null)}
            style={styles.dueClear}
            accessibilityRole="button"
            accessibilityLabel="Clear due date"
            hitSlop={8}
            testID="iou-edit-due-clear">
            <Icon name="close" size={16} color={c.outline} />
          </Pressable>
        ) : null}
      </View>
      {showPicker ? <DateTimePicker value={due ?? new Date()} mode="date" onChange={onPickerChange} /> : null}

      <Text style={styles.label}>Note</Text>
      <TextInput
        style={styles.noteInput}
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional) — e.g. Goa trip, dinner"
        placeholderTextColor={c.outline}
        accessibilityLabel="Note"
        testID="iou-edit-note"
      />

      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite" testID="iou-edit-error">
          {error}
        </Text>
      ) : null}
      <Button label="Save changes" variant="brand" onPress={onSave} testID="iou-edit-save" style={styles.save} />
    </BottomSheet>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    title: { ...typography.headlineSm, fontSize: 18, color: c.onSurface, marginBottom: spacing.sm },
    hint: { ...typography.bodyMd, color: c.outline },
    label: { ...typography.labelSm, color: c.outline, letterSpacing: 0.4, marginBottom: spacing.xs, marginTop: spacing.sm },
    segment: { flexDirection: 'row', gap: spacing.xs, backgroundColor: c.surfaceContainerHigh, borderRadius: radii.default, padding: spacing.xs },
    segmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, height: 40, borderRadius: radii.sm },
    segmentBtnActive: { backgroundColor: c.surfaceContainerLowest },
    segDot: { width: 8, height: 8, borderRadius: radii.full },
    segmentText: { ...typography.labelMd, color: c.outline },
    segmentTextActive: { color: c.onSurface },
    amountBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      minHeight: 56,
    },
    amountCurrency: { ...typography.headlineMd, color: c.primaryContainer },
    amountInput: { flex: 1, ...typography.headlineLg, fontSize: 24, color: c.onSurface, padding: 0 },
    dueRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
    dueBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      minHeight: 48,
    },
    dueText: { ...typography.bodyMd, color: c.onSurface },
    dueClear: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    noteInput: {
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      minHeight: 48,
      ...typography.bodyMd,
      color: c.onSurface,
    },
    error: { ...typography.bodyMd, color: c.error, marginTop: spacing.sm },
    save: { marginTop: spacing.md },
  });
