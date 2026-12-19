import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CompositeNavigationProp, useFocusEffect, useNavigation } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { BalanceCard } from '../components/BalanceCard';
import { StatTile } from '../components/StatTile';
import { TransactionRow, SectionHeader, SettingsCard, SettingsRow, Badge } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { spacing, typography, useColors, ColorTokens } from '../../../theme';
import {
  useTransactionsStore,
  selectPending,
  selectApproved,
  selectActiveAccounts,
} from '../../transactions/state/transactionsStore';
import { calculateBalance } from '../../../domain/accounts/account.rules';
import { getCategoryVisual } from '../../../shared/constants/categoryVisuals';
import { formatTransactionTimestamp } from '../../../shared/utils/date';
import { isLinkedRefund } from '../../../domain/transactions/transaction.rules';
import { rowBalanceFor } from '../../../domain/accounts/runningBalance';
import { useRunningBalances } from '../../transactions/hooks/useRunningBalances';
import { transferRowSubtitle } from '../../transfers/transferLabels';
import { useSyncRunStore } from '../../sms-sync/syncRunner';
import { useSmsSyncActions } from '../../sms-sync/useSmsSyncActions';
import { greetingFor } from '../../profile/utils/greeting';
import { ProfileSettingsSheet } from '../../profile/components/ProfileSettingsSheet';
import { MainTabParamList, RootStackParamList } from '../../../app/navigation/routes';
import {
  periodTotals,
  spendByCategory,
} from '../../../domain/insights/insights.rules';
import { categoryFilterFor } from '../../transactions/filters/transactionFilters';
import { PeriodSelector } from '../../insights/components/PeriodSelector';
import { PeriodNotices } from '../../insights/components/PeriodNotices';
import { WhereItWentCard } from '../../insights/components/WhereItWentCard';
import { useSelectedPeriod, usePeriodNotices } from '../../insights/hooks/usePeriod';
import { formatMonthYear, overrideLabel, PERIOD_CAPTION } from '../../insights/insightLabels';
import { useRedacted } from '../../../shared/privacy/redaction';
import { registerTourScroller, useTourTarget } from '../../tour/tourTargets';
import { replayTour } from '../../tour/tourStore';
import { readerHintVisible, useSmsReaderStore } from '../../sms-sync/smsReaderStore';
import { ReaderUpgradeHint } from '../components/ReaderUpgradeHint';
import { LastReadBanner } from '../components/LastReadBanner';
import { lastReadBannerVisible, staleReadDays } from '../../sms-sync/lastRead';
import { newAccountsLabel, newAccountsWindow, useNewAccountsStore } from '../../sms-sync/newAccountsStore';
import { useSuggestionSession } from '../../sms-sync/suggestionSession';
// Consolidated Home sections (Vibrant Pulse): data lifted from the old banners.
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { uncategorisedItems } from '../../../domain/categories/category.rules';
import { useBillsStore } from '../../bills/state/billsStore';
import { dueBannerModel } from '../../../domain/bills/bill.rules';
import { useBudgetsStore } from '../../budgets/state/budgetsStore';
import { budgetSummary, currentMonthRange, hasAnyBudget } from '../../../domain/budgets/budget.rules';
import { BudgetBar } from '../../budgets/components/BudgetBar';
import { budgetStateColors, BUDGET_STATE_LABEL, spentOfLabel } from '../../budgets/budgetLabels';
import { useIouStore } from '../../iou/state/iouStore';
import { hasUnsettled, totals as iouTotals } from '../../../domain/iou/iou.rules';
import { youGetLabel, youOweLabel } from '../../iou/iouLabels';
import { useTransferPairs } from '../../transfers/useTransferPairs';
import { useDuplicatePairs } from '../../duplicates/useDuplicatePairs';
import { useMeaningReviewItems } from '../../meaning/useMeaningReview';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export function HomeScreen() {
  const pal = useColors();
  const styles = useMemo(() => makeStyles(pal), [pal]);
  const navigation = useNavigation<Nav>();
  const { handleSyncSms, handleRescan } = useSmsSyncActions();
  const transactions = useTransactionsStore(state => state.transactions);
  const accounts = useTransactionsStore(useShallow(selectActiveAccounts));
  const allAccounts = useTransactionsStore(state => state.accounts);
  const runningBalances = useRunningBalances();
  const allAccountById = useMemo(() => new Map(allAccounts.map(a => [a.id, a])), [allAccounts]);
  const pending = useTransactionsStore(useShallow(selectPending));
  const approved = useTransactionsStore(useShallow(selectApproved));
  const userName = useTransactionsStore(state => state.userName);
  const categories = useTransactionsStore(state => state.categories);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // R5: one-time "re-read with the new reader" hint (phones where v1 recorded SMS).
  const hasOnboarded = useTransactionsStore(state => state.hasOnboarded);
  const readerLoaded = useSmsReaderStore(state => state.loaded);
  const readerVersionSeen = useSmsReaderStore(state => state.readerVersionSeen);
  // R5-fix C2: undecided "new accounts found" (kept across auto-read runs).
  const newAccountRows = useNewAccountsStore(state => state.rows);
  useEffect(() => {
    useNewAccountsStore.getState().refresh().catch(() => undefined);
  }, []);
  const showReaderHint = useMemo(
    () =>
      readerHintVisible({
        loaded: readerLoaded,
        hasOnboarded,
        readerVersionSeen,
        transactions,
      }),
    [readerLoaded, hasOnboarded, readerVersionSeen, transactions],
  );
  // R4c: the tour scrolls Home so a target is visible, and spotlights the
  // period chips.
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const periodTargetRef = useTourTarget('home.periods');
  useEffect(
    () =>
      registerTourScroller('Home', {
        scrollBy: dy =>
          scrollRef.current?.scrollTo({ y: Math.max(0, scrollY.current + dy), animated: true }),
      }),
    [],
  );
  // R4b: live scan progress (counts only) for the Balance card.
  const syncRunning = useSyncRunStore(state => state.running);
  const syncScanned = useSyncRunStore(state => state.scanned);
  const syncTotal = useSyncRunStore(state => state.total);
  const syncCancelling = useSyncRunStore(state => state.cancelRequested);
  const cancelSync = useSyncRunStore(state => state.cancel);
  // R4c: the user's name (greeting + avatar initial) and every amount are
  // masked while the feedback screenshot is taken.
  const redacted = useRedacted();
  const shownName = redacted ? '' : userName;
  const greeting = greetingFor(new Date(), shownName);
  const avatarInitial = shownName.trim().charAt(0).toUpperCase();

  // R4: the selected period (shared with Transactions) + this screen's
  // injected now (device clock, refreshed on focus).
  const { period, setPeriod, override, now, range } = useSelectedPeriod();
  // R5j (G9): "Last read N days ago" — only when no read completed for > 3 days.
  const lastReadAt = useSmsReaderStore(state => state.lastReadAt);
  const smsLastSyncedAt = useTransactionsStore(state => state.smsLastSyncedAt);
  const staleDays = useMemo(
    () => staleReadDays({ lastReadAt, lastSyncedAt: smsLastSyncedAt, nowMs: now.getTime() }),
    [lastReadAt, smsLastSyncedAt, now],
  );
  const showLastRead = lastReadBannerVisible({
    loaded: readerLoaded,
    hasOnboarded,
    hasActiveAccounts: accounts.length > 0,
    syncing: syncRunning,
    staleDays,
  });
  const { earliestApprovedAt, pendingCount } = usePeriodNotices(range);

  // Total balance stays all-time (balances are never period-limited).
  const totalBalanceMinor = accounts
    .filter(account => account.type !== 'credit_card')
    .reduce((sum, account) => sum + calculateBalance(account, transactions, account.id), 0);

  // R4 (fixes B5): the tiles follow the selected period — approved rows in
  // the range only. R3a/R3b: one income/expense rule for every total —
  // transfers and hidden duplicates never count; a linked refund reduces
  // spend instead of counting as income.
  const { incomeMinor: periodIncome, expenseMinor: periodExpense } = useMemo(
    () => periodTotals(transactions, range),
    [transactions, range],
  );
  // R4e: all categories — the donut folds the small ones into "Other".
  const breakdown = useMemo(() => spendByCategory(transactions, range), [transactions, range]);
  const periodCaption = PERIOD_CAPTION[period];

  function openCategory(categoryId: string) {
    useTransactionsStore.getState().setTransactionFilters(categoryFilterFor(categoryId));
    navigation.navigate('Transactions');
  }

  const recent = approved.slice(0, 4);

  // --- Consolidated "Needs attention" + "Summary" data (lifted from the old
  // standalone banner/cards so Home can render them as dense grouped rows). ---
  const bills = useBillsStore(state => state.bills);
  const budgets = useBudgetsStore(state => state.budgets);
  const iouShares = useIouStore(state => state.shares);
  useFocusEffect(
    useCallback(() => {
      useBillsStore.getState().refresh().catch(() => undefined);
      useBudgetsStore.getState().refresh().catch(() => undefined);
      useIouStore.getState().refresh().catch(() => undefined);
    }, []),
  );
  const billsModel = useMemo(() => dueBannerModel(bills, now), [bills, now]);
  const uncatCount = useMemo(() => uncategorisedItems(transactions).length, [transactions]);
  const reviewCount =
    useTransferPairs().length + useDuplicatePairs().length + useMeaningReviewItems().length;
  const budgetRange = useMemo(() => currentMonthRange(now), [now]);
  const budgetSum = useMemo(
    () => budgetSummary(budgets, categories, transactions, budgetRange),
    [budgets, categories, transactions, budgetRange],
  );
  const budgetShown = hasAnyBudget(budgets);
  const budgetOverall = budgetSum.overall;
  const iouSums = useMemo(() => iouTotals(iouShares), [iouShares]);
  const iouShown = hasUnsettled(iouShares);

  /**
   * Normal Sync, or (R4b) a Settings gap scan: `gap.window` is scanned and
   * `gap.onCompleted` (save the new start) runs only if the scan finished.
   */
  /**
   * R5: re-read the whole R4b window (sync start → now) with reader v2.
   * Dedup by sourceReferenceHash: items already recorded are never touched;
   * new ones land in Pending. The sync cursor does not move.
   */
  /**
   * R5-fix C2: open the stored "New accounts found". The in-memory cards are
   * used when present; otherwise [earliest first-seen → now] is re-read (a
   * gap scan: the cursor does not move) to rebuild them.
   */
  async function openNewAccounts() {
    const session = useSuggestionSession.getState();
    if (session.runId && session.groups.length > 0) {
      navigation.navigate('SmsSuggestions', { runId: session.runId });
      return;
    }
    const window = newAccountsWindow(useNewAccountsStore.getState().rows, Date.now());
    if (!window) return;
    await handleSyncSms({ window, kind: 'gap', onCompleted: async () => undefined });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        onScroll={event => {
          scrollY.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}>
        <View style={styles.greetingRow}>
          <Pressable
            style={({ pressed }) => [styles.greetingMain, pressed && styles.pressed]}
            onPress={() => setSettingsOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`${greeting}. Edit profile and approval settings`}
            testID="home-greeting">
            <View style={styles.avatar}>
              {avatarInitial ? (
                <Text style={styles.avatarText}>{avatarInitial}</Text>
              ) : (
                <Icon name="account-outline" size={22} color={pal.onBrand} />
              )}
            </View>
            <View style={styles.greetingTextWrap}>
              <Text style={styles.greeting}>{greeting}</Text>
              <Text style={styles.dateLine}>{formatMonthYear(now)}</Text>
            </View>
          </Pressable>
          {/* <Pressable
            onPress={() => navigation.navigate('Transactions')}
            accessibilityRole="button"
            accessibilityLabel="Search transactions"
            testID="home-search"
            style={({ pressed }) => [styles.gearButton, pressed && styles.pressed]}>
            <Icon name="magnify" size={24} color={pal.outline} />
          </Pressable> */}
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            testID="home-settings"
            style={({ pressed }) => [styles.gearButton, pressed && styles.pressed]}>
            <Icon name="cog-outline" size={24} color={pal.outline} />
          </Pressable>
        </View>

        <BalanceCard
          totalBalanceMinor={totalBalanceMinor}
          onAddRecord={() => navigation.navigate('AddRecord')}
          onSyncSms={() => handleSyncSms()}
          syncProgress={
            syncRunning
              ? { scanned: syncScanned, total: syncTotal, cancelling: syncCancelling }
              : null
          }
          onCancelSync={cancelSync}
        />

        <View ref={periodTargetRef} collapsable={false} style={styles.periodBlock}>
          <PeriodSelector
            value={period}
            onChange={setPeriod}
            override={override}
            onCustomPress={() => navigation.navigate('Insights')}
          />
          <PeriodNotices
            range={range}
            earliestApprovedAt={earliestApprovedAt}
            pendingCount={pendingCount}
          />
        </View>

        <View style={styles.statsRow}>
          <StatTile label="INCOME" amountMinor={periodIncome} caption={periodCaption} tone="income" />
          <StatTile label="EXPENSES" amountMinor={periodExpense} caption={periodCaption} tone="expense" />
        </View>

        {showReaderHint ? (
          <ReaderUpgradeHint
            onReread={() => handleRescan()}
            onDismiss={() => useSmsReaderStore.getState().markReaderSeen().catch(() => undefined)}
          />
        ) : null}

        {showLastRead && staleDays !== null ? (
          <LastReadBanner
            days={staleDays}
            onSync={() => handleSyncSms()}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : null}

        {(() => {
          const attention = [
            newAccountRows.length > 0 && (
              <SettingsRow
                key="new-accounts"
                icon="bank-plus"
                title="New accounts found"
                caption="SMS from accounts you have not added yet"
                testID="home-new-accounts"
                onPress={() => openNewAccounts()}
                right={<BadgeChevron label={newAccountsLabel(newAccountRows.length)} pal={pal} styles={styles} />}
              />
            ),
            pending.length > 0 && (
              <SettingsRow
                key="pending"
                icon="clock-outline"
                title="Pending approval"
                caption="Detected from SMS & UPI — approve before recording"
                testID="home-pending-row"
                onPress={() => navigation.navigate('Pending')}
                right={<BadgeChevron label={`${pending.length} waiting`} pal={pal} styles={styles} />}
              />
            ),
            billsModel && (
              <SettingsRow
                key="bills"
                icon="file-document-outline"
                title={`${billsModel.count} bill${billsModel.count === 1 ? '' : 's'} due`}
                caption={`${formatRupeesFromMinor(billsModel.totalMinor)}${billsModel.nextDueDate
                    ? ` · Next ${new Date(billsModel.nextDueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                    : ''
                  }`}
                testID="home-bills-row"
                onPress={() => navigation.navigate('Bills')}
                right={
                  <BadgeChevron
                    label={formatRupeesFromMinor(billsModel.totalMinor)}
                    tone={billsModel.hasOverdue ? 'error' : 'warning'}
                    pal={pal}
                    styles={styles}
                  />
                }
              />
            ),
            uncatCount > 0 && (
              <SettingsRow
                key="uncat"
                icon="help-circle-outline"
                title="Uncategorised"
                caption="Tap to sort into categories"
                testID="home-uncategorised"
                onPress={() => navigation.navigate('Uncategorised')}
                right={<BadgeChevron label={`${uncatCount} txn${uncatCount === 1 ? '' : 's'}`} pal={pal} styles={styles} />}
              />
            ),
            reviewCount > 0 && (
              <SettingsRow
                key="review"
                icon="checkbox-marked-circle-outline"
                title="To review"
                caption="Possible transfers, duplicates and rules"
                testID="home-review"
                onPress={() => navigation.navigate('Review')}
                right={<BadgeChevron label={`${reviewCount}`} pal={pal} styles={styles} />}
              />
            ),
          ].filter(Boolean);
          if (attention.length === 0) return null;
          return (
            <View>
              <SectionHeader label="Needs attention" style={styles.homeHeader} />
              <SettingsCard dividers>{attention}</SettingsCard>
            </View>
          );
        })()}

        {(budgetShown || iouShown) ? (
          <View>
            <SectionHeader label="Summary" style={styles.homeHeader} />
            <SettingsCard dividers>
              {budgetShown ? (
                <Pressable
                  onPress={() => navigation.navigate('Budgets')}
                  accessibilityRole="button"
                  accessibilityLabel="Budget"
                  testID="home-budget-row"
                  style={({ pressed }) => [styles.summaryRow, pressed && styles.rowPressed]}>
                  <View style={styles.summaryTop}>
                    <View style={styles.iconChip}>
                      <Icon name="gauge" size={20} color={pal.primary} />
                    </View>
                    <View style={styles.summaryText}>
                      <Text style={styles.rowTitle}>Budget</Text>
                      {budgetOverall ? (
                        <Text style={styles.rowCaption}>
                          {spentOfLabel(budgetOverall.actualMinor, budgetOverall.budgetMinor)}
                        </Text>
                      ) : (
                        <Text style={styles.rowCaption}>Tracking category budgets</Text>
                      )}
                    </View>
                    {budgetOverall ? (
                      <Text style={[styles.rowState, { color: budgetStateColors(pal)[budgetOverall.state].fg }]}>
                        {BUDGET_STATE_LABEL[budgetOverall.state]}
                      </Text>
                    ) : null}
                    <Icon name="chevron-right" size={22} color={pal.outline} />
                  </View>
                  {budgetOverall ? <BudgetBar progress={budgetOverall} /> : null}
                </Pressable>
              ) : null}
              {iouShown ? (
                <SettingsRow
                  icon="account-cash-outline"
                  title="People & IOUs"
                  caption={`${youGetLabel(iouSums.youGetMinor)} · ${youOweLabel(iouSums.youOweMinor)}`}
                  testID="home-iou-row"
                  onPress={() => navigation.navigate('People')}
                  chevron
                />
              ) : null}
            </SettingsCard>
          </View>
        ) : null}

        <WhereItWentCard
          rows={breakdown}
          categories={categories}
          period={period}
          caption={override ? overrideLabel(override) : undefined}
          onPressCategory={openCategory}
          onSeeAll={() => navigation.navigate('Insights')}
        />

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <SectionHeader label="Recent" style={styles.recentHeader} />
            <Text style={styles.seeAll} onPress={() => navigation.navigate('Transactions')}>
              View All
            </Text>
          </View>
          <SettingsCard>
            {recent.map((transaction, index) => {
              const visual = getCategoryVisual(
                transaction.categoryId,
                categories.find(c => c.id === transaction.categoryId), pal);
              return (
                <View key={transaction.id}>
                  {index > 0 ? <View style={styles.recentDivider} /> : null}
                  <View style={styles.recentRow}>
                    <TransactionRow
                      merchantName={transaction.merchantName}
                      subtitle={
                        transaction.type === 'transfer'
                          ? transferRowSubtitle(transaction, allAccounts)
                          : formatTransactionTimestamp(transaction.occurredAt, now)
                      }
                      amountMinor={transaction.amountMinor}
                      type={transaction.type}
                      status={transaction.status}
                      tag={isLinkedRefund(transaction) ? 'Refund' : null}
                      balance={rowBalanceFor(
                        transaction,
                        transaction.accountId,
                        runningBalances,
                        allAccountById.get(transaction.accountId),
                      )}
                      icon={<Icon name={visual.icon} size={22} color={visual.iconColor} />}
                      onPress={() =>
                        navigation.navigate('TransactionDetail', { transactionId: transaction.id })
                      }
                    />
                  </View>
                </View>
              );
            })}
          </SettingsCard>
        </View>
      </ScrollView>
      <ProfileSettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onReplayTour={() => {
          setSettingsOpen(false);
          scrollRef.current?.scrollTo({ y: 0, animated: false });
          replayTour();
        }}
      />
    </SafeAreaView>
  );
}

function BadgeChevron({
  label,
  tone = 'warning',
  pal,
  styles,
}: {
  label: string;
  tone?: 'warning' | 'neutral' | 'error';
  pal: ColorTokens;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.badgeChevron}>
      <Badge label={label} tone={tone === 'neutral' ? 'neutral' : 'warning'} />
      <Icon name="chevron-right" size={22} color={pal.outline} />
    </View>
  );
}

const makeStyles = (pal: ColorTokens) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: pal.surface,
  },
  homeHeader: { marginTop: 0 },
  recentHeader: { marginTop: 0, marginBottom: 0, marginLeft: 0 },
  recentRow: { paddingHorizontal: spacing.md, paddingVertical: 2 },
  recentDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: pal.outlineVariant,
    marginLeft: spacing.md + 48 + spacing.md,
  },
  badgeChevron: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  summaryRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, gap: spacing.sm },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  summaryText: { flex: 1 },
  iconChip: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: pal.surfaceContainerLowest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { ...typography.labelLg, color: pal.onSurface },
  rowCaption: { ...typography.bodyMd, color: pal.onSurfaceVariant },
  rowState: { ...typography.labelMd },
  rowPressed: { backgroundColor: pal.surfaceContainer },
  scroll: {
    flex: 1,
  },
  content: {
    padding: spacing.screen,
    gap: spacing.lg,
    paddingBottom: spacing.xl * 2,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
  },
  greetingMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  gearButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    // Logo green disc, white initial (cream is under 4.5:1 at this size).
    backgroundColor: pal.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.headlineSm,
    color: pal.onBrand,
  },
  greetingTextWrap: {
    flex: 1,
  },
  greeting: {
    ...typography.headlineLgMobile,
    color: pal.onSurface,
  },
  dateLine: {
    ...typography.bodyMd,
    color: pal.outline,
    marginTop: spacing.xs,
  },
  periodBlock: {
    gap: spacing.xs,
    marginBottom: -spacing.sm,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.headlineSm,
    fontSize: 18,
    color: pal.onSurface,
  },
  waitingBadge: {
    backgroundColor: pal.pendingBg,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  waitingBadgeText: {
    ...typography.labelMd,
    color: pal.pendingFg,
  },
  seeAll: {
    ...typography.labelLg,
    color: pal.primary,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: pal.surfaceContainerLow,
    borderRadius: 12,
    padding: spacing.md,
  },
  infoBannerText: {
    ...typography.bodyMd,
    color: pal.onSurfaceVariant,
    flex: 1,
  },
});
