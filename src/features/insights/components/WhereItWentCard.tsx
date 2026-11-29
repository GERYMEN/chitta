import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card } from '../../../shared/ui';
import { spacing, typography, useColors, ColorTokens } from '../../../theme';
import { Category } from '../../../domain/categories/category.types';
import { Period } from '../../../domain/periods/period.types';
import { CategorySpend } from '../../../domain/insights/insights.types';
import { CategoryDonut } from './CategoryDonut';
import { noSpendingLabel, PERIOD_CAPTION } from '../insightLabels';

export interface WhereItWentCardProps {
  /** spendByCategory(...) for the selected period (the donut folds small ones). */
  rows: ReadonlyArray<CategorySpend>;
  categories: ReadonlyArray<Category>;
  period: Period;
  /** Overrides the preset caption (e.g. the month / custom range label). */
  caption?: string;
  onPressCategory: (categoryId: string) => void;
  /** "See all ›" — and the folded "Other" row — open the Insights screen. */
  onSeeAll: () => void;
}

/**
 * R4 Home card, R4e as a donut: one slice per category for the selected
 * period (small ones folded into "Other"), the total spent in the centre and
 * a legend (dot, name, %, amount); an empty state when nothing was spent. A
 * category slice / legend row opens Transactions filtered to it; "Other"
 * opens Insights (as the folded bar did).
 */
export function WhereItWentCard({
  rows,
  categories,
  period,
  caption,
  onPressCategory,
  onSeeAll,
}: WhereItWentCardProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <Card style={styles.card} testID="where-it-went-card">
      <View style={styles.header}>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>Where it went</Text>
          <Text style={styles.caption}>{caption ?? PERIOD_CAPTION[period]}</Text>
        </View>
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel="See all insights"
          testID="where-it-went-see-all"
          style={({ pressed }) => [styles.seeAll, pressed && styles.pressed]}>
          <Text style={styles.seeAllText}>See all ›</Text>
        </Pressable>
      </View>
      {!rows.some(row => row.spendMinor > 0) ? (
        <Text style={styles.empty} testID="where-it-went-empty">
          {noSpendingLabel(period)}
        </Text>
      ) : (
        <CategoryDonut
          rows={rows}
          categories={categories}
          onPressSlice={categoryId => (categoryId === null ? onSeeAll() : onPressCategory(categoryId))}
          testID="where-it-went-chart"
        />
      )}
    </Card>
  );
}

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    ...typography.headlineSm,
    fontSize: 18,
    color: c.onSurface,
  },
  caption: {
    ...typography.labelMd,
    color: c.outline,
  },
  seeAll: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  seeAllText: {
    ...typography.labelLg,
    color: c.primary,
  },
  pressed: {
    opacity: 0.6,
  },
  empty: {
    ...typography.bodyMd,
    color: c.outline,
    paddingVertical: spacing.sm,
  },
});
