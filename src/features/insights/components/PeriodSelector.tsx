import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Chip } from '../../../shared/ui';
import { spacing } from '../../../theme';
import { Period, PeriodOverride } from '../../../domain/periods/period.types';
import { PERIODS } from '../../../domain/periods/period.rules';
import { overrideLabel, periodChipA11yLabel } from '../insightLabels';

export interface PeriodSelectorProps {
  value: Period;
  onChange: (period: Period) => void;
  /** Active month/custom override (null = a preset is selected). */
  override?: PeriodOverride | null;
  /** When set, a trailing "Custom" chip appears; tapping it runs this. */
  onCustomPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * R4: the one period selector (Home, Transactions, Insights). Chips
 * 1M 3M 6M 9M 1Y; each touch target is at least 48×48dp around the 36dp
 * pill, and the selected chip announces "selected" (same pattern as the
 * Transactions filter chips). Stateless: the value lives in the store.
 */
export function PeriodSelector({ value, onChange, override = null, onCustomPress, style }: PeriodSelectorProps) {
  const hasOverride = override != null;
  return (
    <View style={[styles.row, style]} testID="period-selector">
      {PERIODS.map(period => {
        const selected = !hasOverride && period === value;
        return (
          <Pressable
            key={period}
            onPress={() => onChange(period)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={periodChipA11yLabel(period)}
            testID={`period-chip-${period}`}
            style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
            <Chip label={period} tone={selected ? 'active' : 'neutral'} />
          </Pressable>
        );
      })}
      {onCustomPress ? (
        <Pressable
          onPress={onCustomPress}
          accessibilityRole="button"
          accessibilityState={{ selected: hasOverride }}
          accessibilityLabel={hasOverride ? `Custom range, ${overrideLabel(override!)}` : 'Custom date range'}
          testID="period-chip-custom"
          style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
          <Chip label={hasOverride ? overrideLabel(override!) : 'Custom'} tone={hasOverride ? 'active' : 'neutral'} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  target: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
