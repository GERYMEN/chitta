import React, { useMemo, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { BottomSheet, Button, Chip, showSnackbar } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { IouDirection } from '../../../domain/iou/iou.types';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { useIouStore } from '../state/iouStore';
import { parseRupeesToMinor, SPLIT_ERROR_TEXT } from '../iouLabels';

interface Target {
  personId: string | null;
  newName: string | null;
}

const QUICK_ADDS = [10000, 50000, 100000]; // +₹100 / +₹500 / +₹1,000 (paise)

function fmtDue(d: Date): string {
  return `${d.getDate()} ${d.toLocaleDateString('en-IN', { month: 'short' })}`;
}

/**
 * R10/R13 manual entry. "You owe someone" (borrowed) or "Someone owes you"
 * (lent). Pick ONE person, or several to split one amount EQUALLY among them
 * (group split). Optional due date drives overdue badges. Person is free text.
 */
export function ManualIouSheet({
  visible,
  onClose,
  initialPersonName = '',
}: {
  visible: boolean;
  onClose: () => void;
  initialPersonName?: string;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const people = useIouStore(state => state.people);
  const addManual = useIouStore(state => state.addManual);
  const addGroup = useIouStore(state => state.addGroup);
  const [direction, setDirection] = useState<IouDirection>('borrowed');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newNames, setNewNames] = useState<string[]>([]);
  const [nameDraft, setNameDraft] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [due, setDue] = useState<Date | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setDirection('borrowed');
      setSelectedIds(new Set());
      setNewNames(initialPersonName.trim() ? [initialPersonName.trim()] : []);
      setNameDraft('');
      setAmount('');
      setNote('');
      setDue(null);
      setShowPicker(false);
      setError(null);
    }
  }, [visible, initialPersonName]);

  const targets: Target[] = useMemo(
    () => [
      ...Array.from(selectedIds).map(id => ({ personId: id, newName: null })),
      ...newNames.map(n => ({ personId: null, newName: n })),
    ],
    [selectedIds, newNames],
  );
  const amountMinor = parseRupeesToMinor(amount);
  const perHead =
    amountMinor != null && targets.length > 1 ? Math.floor(amountMinor / targets.length) : null;

  function toggleId(id: string) {
    setError(null);
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function addName() {
    const n = nameDraft.trim();
    if (!n) return;
    const existing = people.find(p => p.name.trim().toLowerCase() === n.toLowerCase());
    if (existing) {
      toggleId(existing.id);
    } else if (!newNames.some(x => x.toLowerCase() === n.toLowerCase())) {
      setNewNames(prev => [...prev, n]);
    }
    setNameDraft('');
    setError(null);
  }

  function onPickerChange(event: DateTimePickerEvent, date?: Date) {
    if (Platform.OS !== 'ios') setShowPicker(false);
    if (event.type === 'set' && date) setDue(date);
  }

  async function onSave() {
    if (amountMinor == null) {
      setError(SPLIT_ERROR_TEXT['amount-not-whole']);
      return;
    }
    if (targets.length === 0) {
      setError(SPLIT_ERROR_TEXT['no-person']);
      return;
    }
    const dueAt = due ? due.toISOString() : null;
    const failure =
      targets.length === 1
        ? await addManual({
            direction,
            personId: targets[0].personId,
            newName: targets[0].newName,
            amountMinor,
            note,
            dueAt,
          })
        : await addGroup({ direction, people: targets, totalMinor: amountMinor, note, dueAt });
    if (failure) {
      setError(SPLIT_ERROR_TEXT[failure]);
      return;
    }
    onClose();
    const them = targets.length === 1 ? 'they' : `${targets.length} people`;
    showSnackbar({
      message: direction === 'borrowed' ? `Noted: you owe ${them === 'they' ? '' : them}`.trim() : 'Noted: owed to you',
    });
  }

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Add an IOU</Text>

      {/* Direction segmented */}
      <View style={styles.segment} accessibilityRole="radiogroup">
        {(['borrowed', 'lent'] as const).map(d => (
          <Pressable
            key={d}
            onPress={() => setDirection(d)}
            accessibilityRole="radio"
            accessibilityState={{ selected: direction === d }}
            style={[styles.segmentBtn, direction === d && styles.segmentBtnActive]}
            testID={`iou-direction-${d}`}>
            <View style={[styles.segDot, { backgroundColor: d === 'lent' ? c.approvedFg : c.failedFg }]} />
            <Text style={[styles.segmentText, direction === d && styles.segmentTextActive]}>
              {d === 'borrowed' ? 'I owe them' : 'They owe me'}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* People */}
      <Text style={styles.label}>
        People{targets.length > 1 ? ` · splitting among ${targets.length}` : ''}
      </Text>
      <View style={styles.addRow}>
        <TextInput
          style={styles.nameInput}
          value={nameDraft}
          onChangeText={setNameDraft}
          onSubmitEditing={addName}
          placeholder="Type a name, then Add"
          placeholderTextColor={c.outline}
          returnKeyType="done"
          accessibilityLabel="Person name"
          testID="iou-manual-name"
        />
        <Pressable onPress={addName} style={styles.addBtn} accessibilityRole="button" accessibilityLabel="Add person">
          <Icon name="plus" size={18} color={c.onObsidian} />
        </Pressable>
      </View>
      {targets.length > 0 ? (
        <View style={styles.chips}>
          {Array.from(selectedIds).map(id => {
            const p = people.find(x => x.id === id);
            return (
              <Pressable key={id} onPress={() => toggleId(id)} style={styles.chipTouch} accessibilityLabel={`Remove ${p?.name ?? ''}`}>
                <Chip label={p?.name ?? '?'} tone="active" icon={<Icon name="close" size={12} color={c.onObsidian} />} />
              </Pressable>
            );
          })}
          {newNames.map(n => (
            <Pressable
              key={n}
              onPress={() => setNewNames(prev => prev.filter(x => x !== n))}
              style={styles.chipTouch}
              accessibilityLabel={`Remove ${n}`}>
              <Chip label={n} tone="active" icon={<Icon name="close" size={12} color={c.onObsidian} />} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {people.length > 0 ? (
        <View style={styles.chips}>
          {people
            .filter(p => !selectedIds.has(p.id))
            .slice(0, 12)
            .map(p => (
              <Pressable key={p.id} onPress={() => toggleId(p.id)} style={styles.chipTouch} accessibilityLabel={`Add ${p.name}`}>
                <Chip label={p.name} />
              </Pressable>
            ))}
        </View>
      ) : null}

      {/* Amount */}
      <Text style={styles.label}>{targets.length > 1 ? 'Total amount' : 'Amount'}</Text>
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
          testID="iou-manual-amount"
        />
      </View>
      <View style={styles.quickRow}>
        {QUICK_ADDS.map(q => (
          <Pressable
            key={q}
            onPress={() => {
              setAmount(String(((amountMinor ?? 0) + q) / 100));
              setError(null);
            }}
            style={styles.quickChip}
            accessibilityRole="button">
            <Text style={styles.quickText}>+{formatRupeesFromMinor(q)}</Text>
          </Pressable>
        ))}
        {amount !== '' ? (
          <Pressable onPress={() => setAmount('')} style={styles.quickChip} accessibilityRole="button">
            <Text style={[styles.quickText, { color: c.failedFg }]}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {perHead != null ? (
        <Text style={styles.splitHint} testID="iou-split-hint">
          Split equally · {formatRupeesFromMinor(perHead)} each
        </Text>
      ) : null}

      {/* Due date */}
      <Text style={styles.label}>Due date (optional)</Text>
      <View style={styles.dueRow}>
        <Pressable onPress={() => setShowPicker(true)} style={styles.dueBtn} accessibilityRole="button" testID="iou-due-pick">
          <Icon name="calendar-month-outline" size={18} color={c.outline} />
          <Text style={styles.dueText}>{due ? `Due ${fmtDue(due)}` : 'No due date'}</Text>
        </Pressable>
        {due ? (
          <Pressable onPress={() => setDue(null)} style={styles.dueClear} accessibilityLabel="Clear due date" hitSlop={8}>
            <Icon name="close" size={16} color={c.outline} />
          </Pressable>
        ) : null}
      </View>
      {showPicker ? (
        <DateTimePicker value={due ?? new Date()} mode="date" onChange={onPickerChange} />
      ) : null}

      {/* Note */}
      <TextInput
        style={styles.noteInput}
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional) — e.g. Goa trip, dinner"
        placeholderTextColor={c.outline}
        accessibilityLabel="Note"
        testID="iou-manual-note"
      />

      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite" testID="iou-manual-error">
          {error}
        </Text>
      ) : null}
      <Button
        label={targets.length > 1 ? `Split among ${targets.length}` : 'Save'}
        variant="brand"
        onPress={onSave}
        testID="iou-manual-save"
        style={styles.save}
      />
    </BottomSheet>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    title: { ...typography.headlineSm, fontSize: 18, color: c.onSurface, marginBottom: spacing.sm },
    label: { ...typography.labelSm, color: c.outline, letterSpacing: 0.4, marginBottom: spacing.xs, marginTop: spacing.sm },

    segment: { flexDirection: 'row', gap: spacing.xs, backgroundColor: c.surfaceContainerHigh, borderRadius: radii.default, padding: spacing.xs },
    segmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, height: 40, borderRadius: radii.sm },
    segmentBtnActive: { backgroundColor: c.surfaceContainerLowest },
    segDot: { width: 8, height: 8, borderRadius: radii.full },
    segmentText: { ...typography.labelMd, color: c.outline },
    segmentTextActive: { color: c.onSurface },

    addRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
    nameInput: {
      flex: 1,
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      minHeight: 48,
      ...typography.bodyMd,
      color: c.onSurface,
    },
    addBtn: { width: 48, height: 48, borderRadius: radii.full, backgroundColor: c.primaryContainer, alignItems: 'center', justifyContent: 'center' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
    chipTouch: { minHeight: 40, justifyContent: 'center' },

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
    quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
    quickChip: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.full, backgroundColor: c.surfaceContainerHigh },
    quickText: { ...typography.labelMd, color: c.onSurface },
    splitHint: { ...typography.labelMd, color: c.approvedFg, marginTop: spacing.xs },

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
      marginTop: spacing.sm,
      ...typography.bodyMd,
      color: c.onSurface,
    },
    error: { ...typography.bodyMd, color: c.error, marginTop: spacing.sm },
    save: { marginTop: spacing.md },
  });
