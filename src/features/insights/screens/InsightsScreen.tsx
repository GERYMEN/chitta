import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { HeaderBackButton } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { spacing, typography, useColors, ColorTokens } from '../../../theme';
import { ChartBars } from '../../../components/charts/ChartBars';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { categoryFilterFor } from '../../transactions/filters/transactionFilters';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import {
  averageBurnMinor,
  monthlyTrend,
  percentChange,
  periodTotals,
  previousRange,
  spendByCategory,
  spendTxnCount,
  trendRange,
} from '../../../domain/insights/insights.rules';
import { MonthBucket } from '../../../domain/insights/insights.types';
import { billSections, dueBannerModel } from '../../../domain/bills/bill.rules';
import { useBillsStore } from '../../bills/state/billsStore';
import { RootStackParamList } from '../../../app/navigation/routes';
import { PeriodSelector } from '../components/PeriodSelector';
import { PeriodNotices } from '../components/PeriodNotices';
import { CategoryDonut } from '../components/CategoryDonut';
import { PeriodRangeSheet } from '../components/PeriodRangeSheet';
import { ProfileSettingsSheet } from '../../profile/components/ProfileSettingsSheet';
import { useSelectedPeriod, usePeriodNotices } from '../hooks/usePeriod';
import {
  averageBurnLabel,
  billNudgeSubtitle,
  changePillLabel,
  manageCategoriesLabel,
  monthBannerValues,
  monthBarA11yLabel,
  monthBarLabel,
  monthDetailTitle,
  netPaceLabel,
  noSpendingLabel,
  overrideLabel,
  PARTIAL_MONTH_FOOTNOTE,
  PERIOD_CAPTION,
  trendSpanLabel,
  txnCountLabel,
  vsPreviousLabel,
} from '../insightLabels';
import { useRedacted } from '../../../shared/privacy/redaction';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/**
 * R4 Insights ("Vibrant Pulse" dense redesign). A sticky period selector, a
 * slim 3-up totals strip (period-on-period income compare, logged-txn count,
 * net pace), a hero "Spending by Category" donut + legend, a monthly income
 * vs spend trend, and a bill-due nudge. A category slice/legend row opens
 * Transactions filtered to it + the period.
 */
export function InsightsScreen() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  // Trend colours: spend in the positive green, income in its brighter container.
  const SPEND_COLOR = c.primary;
  const INCOME_COLOR = c.primaryContainer;
  const navigation = useNavigation<Nav>();
  useRedacted(); // R4c: totals + chart labels masked in the feedback screenshot
  const transactions = useTransactionsStore(state => state.transactions);
  const categories = useTransactionsStore(state => state.categories);
  const bills = useBillsStore(state => state.bills);
  const { period, setPeriod, override, setOverride, now, range } = useSelectedPeriod();
  const { earliestApprovedAt, pendingCount } = usePeriodNotices(range);
  const [rangeSheet, setRangeSheet] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const rangeCaption = override ? overrideLabel(override) : PERIOD_CAPTION[period];

  const totals = useMemo(() => periodTotals(transactions, range), [transactions, range]);
  const prevTotals = useMemo(
    () => periodTotals(transactions, previousRange(range)),
    [transactions, range],
  );
  const incomeChange = percentChange(totals.incomeMinor, prevTotals.incomeMinor);
  const txnCount = useMemo(() => spendTxnCount(transactions, range), [transactions, range]);

  const allCategories = useMemo(() => spendByCategory(transactions, range), [transactions, range]);
  const trendWindow = useMemo(() => trendRange(period, now), [period, now]);
  const trend = useMemo(() => monthlyTrend(transactions, trendWindow), [transactions, trendWindow]);
  const avgBurn = useMemo(() => averageBurnMinor(trend), [trend]);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const selectedMonth: MonthBucket | null =
    trend.find(bucket => bucket.monthKey === selectedMonthKey) ?? trend[trend.length - 1] ?? null;
  const bucketByKey = useMemo(() => new Map(trend.map(b => [b.monthKey, b])), [trend]);
  const trendData = useMemo(
    () =>
      trend.map(bucket => ({
        key: bucket.monthKey,
        label: monthBarLabel(bucket),
        value: bucket.spendMinor,
        secondaryValue: bucket.incomeMinor,
        color: SPEND_COLOR,
      })),
    [trend, SPEND_COLOR],
  );
  const hasPartialMonth = trend.some(bucket => bucket.partial);

  const dueModel = useMemo(() => dueBannerModel(bills, now), [bills, now]);
  const duePayees = useMemo(() => {
    const sections = billSections(bills, now);
    return [...sections.overdue, ...sections.dueSoon].map(b => b.payee);
  }, [bills, now]);

  function openCategory(categoryId: string | null) {
    if (categoryId === null) return;
    useTransactionsStore.getState().setTransactionFilters(categoryFilterFor(categoryId));
    navigation.navigate('Tabs', { screen: 'Transactions' });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <HeaderBackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>Insights</Text>
        <View style={styles.headerActions}>
          <HeaderIconButton
            icon="calendar-blank-outline"
            label="Change date range"
            onPress={() => setRangeSheet(true)}
          />
          <Pressable
            onPress={() => setProfileOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Profile and review tools"
            testID="insights-profile"
            style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
            <Icon name="account" size={18} color={c.onBrand} />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.periodBlock}>
          <PeriodSelector
            value={period}
            onChange={setPeriod}
            override={override}
            onCustomPress={() => setRangeSheet(true)}
          />
          <PeriodNotices
            range={range}
            earliestApprovedAt={earliestApprovedAt}
            pendingCount={pendingCount}
          />
        </View>

        {/* Slim 3-up totals strip */}
        <View style={styles.strip} testID="insights-totals">
          <StripCell
            label="INCOME"
            value={formatRupeesFromMinor(totals.incomeMinor)}
            valueColor={c.onSurface}
            caption={vsPreviousLabel(prevTotals.incomeMinor)}
            captionColor={c.outline}
            badge={
              incomeChange !== null ? (
                <View style={styles.changePill}>
                  <Text style={styles.changePillText}>{changePillLabel(incomeChange)}</Text>
                </View>
              ) : null
            }
          />
          <View style={styles.stripDivider} />
          <StripCell
            label="SPENT"
            value={formatRupeesFromMinor(totals.expenseMinor)}
            valueColor={c.onSurface}
            caption={txnCountLabel(txnCount)}
            captionColor={c.outline}
            badge={<View style={[styles.dot, { backgroundColor: c.tertiaryContainer }]} />}
          />
          <View style={styles.stripDivider} />
          <StripCell
            label="NET"
            value={formatRupeesFromMinor(totals.netMinor, { showPositiveSign: true })}
            valueColor={totals.netMinor < 0 ? c.error : c.primary}
            caption={netPaceLabel(totals.netMinor)}
            captionColor={totals.netMinor < 0 ? c.error : c.outline}
            badge={
              <View
                style={[styles.dot, { backgroundColor: totals.netMinor < 0 ? c.error : c.primary }]}
              />
            }
          />
        </View>

        {/* Hero — Spending by Category */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={styles.cardHeadLeft}>
              <View style={styles.headIcon}>
                <Icon name="chart-donut" size={16} color={c.onSurfaceVariant} />
              </View>
              <Text style={styles.cardTitle}>Spending by Category</Text>
            </View>
            <Text style={styles.cardCaption}>{rangeCaption}</Text>
          </View>
          {allCategories.length === 0 ? (
            <Text style={styles.empty} testID="insights-categories-empty">
              {noSpendingLabel(period)}
            </Text>
          ) : (
            <>
              <CategoryDonut
                rows={allCategories}
                categories={categories}
                onPressSlice={openCategory}
                testID="insights-category-donut"
              />
              <View style={styles.cardDivider} />
              <Pressable
                onPress={() => navigation.navigate('Categories')}
                accessibilityRole="button"
                testID="insights-manage-categories"
                style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
                <Text style={styles.linkText}>{manageCategoriesLabel(categories.length)}</Text>
                <Icon name="chevron-right" size={18} color={c.primary} />
              </Pressable>
            </>
          )}
        </View>

        {/* Monthly Trends */}
        <View style={styles.card} testID="insights-trends">
          <View style={styles.cardHead}>
            <View>
              <Text style={styles.cardTitle}>Monthly Trends</Text>
              <Text style={styles.cardCaption}>{`${trend.length}-month overview`}</Text>
            </View>
            <View style={styles.legend}>
              <LegendSwatch color={INCOME_COLOR} label="Income" />
              <LegendSwatch color={SPEND_COLOR} label="Spent" />
            </View>
          </View>
          {selectedMonth ? (
            <View style={styles.banner} testID="insights-selected-month">
              <View style={styles.bannerLeft}>
                <Icon name="chart-line-variant" size={14} color={c.primary} />
                <Text style={styles.bannerTitle}>{monthDetailTitle(selectedMonth)}</Text>
              </View>
              <Text style={styles.bannerValues}>{monthBannerValues(selectedMonth)}</Text>
            </View>
          ) : null}
          <ChartBars
            data={trendData}
            orientation="vertical"
            secondaryColor={INCOME_COLOR}
            formatValue={value => formatRupeesFromMinor(value)}
            accessibilityLabelFor={datum => {
              const bucket = bucketByKey.get(datum.key);
              return bucket ? monthBarA11yLabel(bucket) : datum.label;
            }}
            onPressBar={datum => setSelectedMonthKey(datum.key)}
            testID="insights-trend-bars"
          />
          <View style={styles.cardDivider} />
          <View style={styles.trendFooter}>
            <Text style={styles.cardCaption}>{averageBurnLabel(avgBurn)}</Text>
            <Pressable
              onPress={() => navigation.navigate('Tabs', { screen: 'Transactions' })}
              accessibilityRole="button"
              testID="insights-detailed-audit"
              style={({ pressed }) => pressed && styles.pressed}>
              <Text style={styles.linkText}>Detailed Audit ›</Text>
            </Pressable>
          </View>
          <Text style={styles.cardCaption}>{trendSpanLabel(trend)}</Text>
          {hasPartialMonth ? <Text style={styles.footnote}>{PARTIAL_MONTH_FOOTNOTE}</Text> : null}
        </View>

        {/* Bill-due nudge */}
        {dueModel ? (
          <View style={styles.nudge} testID="insights-bill-nudge">
            <View style={styles.nudgeChip}>
              <Icon name="lightning-bolt" size={18} color={c.tertiary} />
            </View>
            <View style={styles.nudgeText}>
              <Text style={styles.nudgeTitle} numberOfLines={1}>
                {dueModel.hasOverdue ? 'Recurring bills overdue' : 'Recurring bills due soon'}
              </Text>
              <Text style={styles.nudgeCaption} numberOfLines={1}>
                {billNudgeSubtitle(dueModel.totalMinor, duePayees, dueModel.count)}
              </Text>
            </View>
            <Pressable
              onPress={() => navigation.navigate('Bills')}
              accessibilityRole="button"
              accessibilityLabel="View bills"
              testID="insights-bill-nudge-view"
              style={({ pressed }) => [styles.nudgeButton, pressed && styles.pressed]}>
              <Text style={styles.nudgeButtonText}>View</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <PeriodRangeSheet
        visible={rangeSheet}
        onClose={() => setRangeSheet(false)}
        now={now}
        override={override}
        onApply={setOverride}
        onClear={() => setOverride(null)}
      />
      <ProfileSettingsSheet visible={profileOpen} onClose={() => setProfileOpen(false)} />
    </SafeAreaView>
  );
}

function HeaderIconButton({
  icon,
  label,
  onPress,
}: {
  icon: string;
  label: string;
  onPress: () => void;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
      <Icon name={icon} size={22} color={c.onSurfaceVariant} />
    </Pressable>
  );
}

function StripCell({
  label,
  value,
  valueColor,
  caption,
  captionColor,
  badge,
}: {
  label: string;
  value: string;
  valueColor: string;
  caption: string;
  captionColor: string;
  badge: React.ReactNode;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.stripCell}>
      <View style={styles.stripTop}>
        <Text style={styles.stripLabel}>{label}</Text>
        {badge}
      </View>
      <Text style={[styles.stripValue, { color: valueColor }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.stripCaption, { color: captionColor }]} numberOfLines={1}>
        {caption}
      </Text>
    </View>
  );
}

function LegendSwatch({ color, label }: { color: string; label: string }) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.surface,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.xs,
    },
    headerTitle: {
      ...typography.headlineSm,
      fontSize: 16,
      color: c.onSurface,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatar: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: c.primaryContainer, // logo green, as Home
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 2,
    },
    content: {
      padding: spacing.screen,
      paddingTop: 0,
      paddingBottom: spacing.xl * 2,
      gap: spacing.md,
    },
    periodBlock: {
      gap: spacing.xs,
    },
    // Totals strip
    strip: {
      flexDirection: 'row',
      backgroundColor: c.surfaceContainerLow,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      paddingVertical: spacing.sm + 2,
      paddingHorizontal: spacing.sm,
    },
    stripCell: {
      flex: 1,
      paddingHorizontal: spacing.sm,
    },
    stripDivider: {
      width: StyleSheet.hairlineWidth,
      backgroundColor: c.outlineVariant,
    },
    stripTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    stripLabel: {
      ...typography.labelSm,
      color: c.outline,
      letterSpacing: 0.6,
    },
    stripValue: {
      ...typography.headlineSm,
      fontSize: 18,
      marginTop: spacing.xs,
    },
    stripCaption: {
      ...typography.labelSm,
      marginTop: 2,
    },
    changePill: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 6,
      backgroundColor: c.primaryFixed,
    },
    changePillText: {
      ...typography.labelSm,
      color: c.onPrimaryFixed,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    // Grouped card
    card: {
      backgroundColor: c.surfaceContainerLow,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      padding: spacing.md,
      gap: spacing.sm,
    },
    cardHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    cardHeadLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flexShrink: 1,
    },
    headIcon: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: c.surfaceContainerHighest,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardTitle: {
      ...typography.headlineSm,
      fontSize: 18,
      color: c.onSurface,
    },
    cardCaption: {
      ...typography.labelMd,
      color: c.outline,
    },
    cardDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: c.outlineVariant,
    },
    empty: {
      ...typography.bodyMd,
      color: c.outline,
    },
    link: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    linkText: {
      ...typography.labelLg,
      color: c.primary,
    },
    pressed: {
      opacity: 0.6,
    },
    // Trends
    legend: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    swatch: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    legendText: {
      ...typography.labelSm,
      color: c.onSurfaceVariant,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: c.surfaceContainerHighest,
      borderRadius: 10,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs + 2,
      gap: spacing.sm,
    },
    bannerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    bannerTitle: {
      ...typography.labelMd,
      color: c.onSurface,
      fontWeight: '700',
    },
    bannerValues: {
      ...typography.labelSm,
      color: c.onSurface,
      flexShrink: 1,
      textAlign: 'right',
    },
    trendFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    footnote: {
      ...typography.labelSm,
      color: c.outline,
    },
    // Bill nudge
    nudge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      backgroundColor: c.surfaceContainerLow,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      padding: spacing.sm + 2,
    },
    nudgeChip: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: 'rgba(254, 165, 31, 0.20)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    nudgeText: {
      flex: 1,
    },
    nudgeTitle: {
      ...typography.labelLg,
      color: c.onSurface,
    },
    nudgeCaption: {
      ...typography.labelSm,
      color: c.outline,
      marginTop: 1,
    },
    nudgeButton: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 2,
      borderRadius: 9999,
      backgroundColor: c.onSurface,
    },
    nudgeButtonText: {
      ...typography.labelMd,
      color: c.surfaceContainerLowest,
    },
  });
