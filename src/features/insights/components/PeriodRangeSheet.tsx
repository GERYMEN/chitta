import React, { useMemo, useState, useEffect } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { BottomSheet, Button, Chip } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { PeriodOverride } from '../../../domain/periods/period.types';
import { customOverride, monthOverride } from '../../../domain/periods/period.rules';
import { formatDayMonthYear, formatShortMonthYear } from '../insightLabels';

type Mode = 'month' | 'custom';

export interface PeriodRangeSheetProps {
  visible: boolean;
  onClose: () => void;
  now: Date;
  override: PeriodOverride | null;
  onApply: (override: PeriodOverride) => void;
  /** Back to the 1M…1Y presets. */
  onClear: () => void;
}

/** Last 12 calendar months, newest first. */
function recentMonths(now: Date): Array<{ year: number; month: number }> {
  const out: Array<{ year: number; month: number }> = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ year: d.getFullYear(), month: d.getMonth() });
  }
  return out;
}

/** Month / custom From-To range picker (configured on Insights, applies app-wide). */
export function PeriodRangeSheet({ visible, onClose, now, override, onApply, onClear }: PeriodRangeSheetProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [mode, setMode] = useState<Mode>(override?.kind === 'custom' ? 'custom' : 'month');
  const [from, setFrom] = useState<Date>(() => new Date(override?.fromMs ?? new Date(now.getFullYear(), now.getMonth(), 1).getTime()));
  const [to, setTo] = useState<Date>(() => new Date(override?.toMs ?? now.getTime()));
  const [picking, setPicking] = useState<null | 'from' | 'to'>(null);

  useEffect(() => {
    if (visible) {
      setMode(override?.kind === 'custom' ? 'custom' : 'month');
      setFrom(new Date(override?.fromMs ?? new Date(now.getFullYear(), now.getMonth(), 1).getTime()));
      setTo(new Date(override?.toMs ?? now.getTime()));
      setPicking(null);
    }
  }, [visible, override, now]);

  const months = useMemo(() => recentMonths(now), [now]);
  const invalid = from.getTime() > to.getTime();

  function onPickerChange(event: DateTimePickerEvent, date?: Date) {
    const which = picking;
    if (Platform.OS !== 'ios') setPicking(null);
    if (event.type === 'set' && date && which) {
      if (which === 'from') setFrom(date);
      else setTo(date);
    }
  }

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Choose a range</Text>

      <View style={styles.segment} accessibilityRole="radiogroup">
        {(['month', 'custom'] as const).map(m => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            accessibilityRole="radio"
            accessibilityState={{ selected: mode === m }}
            style={[styles.segmentBtn, mode === m && styles.segmentBtnActive]}
            testID={`range-mode-${m}`}>
            <Text style={[styles.segmentText, mode === m && styles.segmentTextActive]}>
              {m === 'month' ? 'By month' : 'Custom range'}
            </Text>
          </Pressable>
        ))}
      </View>

      {mode === 'month' ? (
        <ScrollView style={styles.monthScroll} contentContainerStyle={styles.monthWrap}>
          {months.map(({ year, month }) => {
            const active =
              override?.kind === 'month' &&
              new Date(override.fromMs).getFullYear() === year &&
              new Date(override.fromMs).getMonth() === month;
            return (
              <Pressable
                key={`${year}-${month}`}
                onPress={() => {
                  onApply(monthOverride(year, month, now));
                  onClose();
                }}
                style={styles.monthTouch}
                accessibilityRole="button"
                testID={`range-month-${year}-${month}`}>
                <Chip label={formatShortMonthYear(new Date(year, month, 1))} tone={active ? 'active' : 'neutral'} />
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.customWrap}>
          <Pressable style={styles.dateRow} onPress={() => setPicking('from')} accessibilityRole="button" testID="range-from">
            <Text style={styles.dateLabel}>From</Text>
            <View style={styles.dateValueWrap}>
              <Icon name="calendar-month-outline" size={18} color={c.outline} />
              <Text style={styles.dateValue}>{formatDayMonthYear(from)}</Text>
            </View>
          </Pressable>
          <Pressable style={styles.dateRow} onPress={() => setPicking('to')} accessibilityRole="button" testID="range-to">
            <Text style={styles.dateLabel}>To</Text>
            <View style={styles.dateValueWrap}>
              <Icon name="calendar-month-outline" size={18} color={c.outline} />
              <Text style={styles.dateValue}>{formatDayMonthYear(to)}</Text>
            </View>
          </Pressable>
          {invalid ? <Text style={styles.error}>“From” must be on or before “To”.</Text> : null}
          {picking ? (
            <DateTimePicker
              value={picking === 'from' ? from : to}
              mode="date"
              maximumDate={now}
              onChange={onPickerChange}
            />
          ) : null}
          <Button
            label="Apply range"
            variant="brand"
            disabled={invalid}
            onPress={() => {
              onApply(customOverride(from, to));
              onClose();
            }}
            style={styles.apply}
            testID="range-apply"
          />
        </View>
      )}

      {override ? (
        <Button
          label="Back to presets"
          variant="ghost"
          onPress={() => {
            onClear();
            onClose();
          }}
          style={styles.clear}
          testID="range-clear"
        />
      ) : null}
    </BottomSheet>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    title: { ...typography.headlineSm, fontSize: 18, color: c.onSurface, marginBottom: spacing.sm },
    segment: { flexDirection: 'row', gap: spacing.xs, backgroundColor: c.surfaceContainerHigh, borderRadius: radii.default, padding: spacing.xs, marginBottom: spacing.md },
    segmentBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 40, borderRadius: radii.sm },
    segmentBtnActive: { backgroundColor: c.surfaceContainerLowest },
    segmentText: { ...typography.labelMd, color: c.outline },
    segmentTextActive: { color: c.onSurface },
    monthScroll: { maxHeight: 180 },
    monthWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    monthTouch: { minHeight: 44, justifyContent: 'center' },
    customWrap: { gap: spacing.sm },
    dateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      minHeight: 52,
    },
    dateLabel: { ...typography.labelLg, color: c.outline },
    dateValueWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    dateValue: { ...typography.bodyLg, color: c.onSurface },
    error: { ...typography.bodyMd, color: c.error },
    apply: { marginTop: spacing.sm },
    clear: { marginTop: spacing.sm },
  });
