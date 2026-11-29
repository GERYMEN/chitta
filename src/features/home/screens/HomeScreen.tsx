import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { BalanceCard } from '../components/BalanceCard';
import { StatTile } from '../components/StatTile';
import { PendingTransactionCard } from '../../pending/components/PendingTransactionCard';
import { TransactionRow, showDialog } from '../../../shared/ui';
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
import { canFastApprove, isLinkedRefund } from '../../../domain/transactions/transaction.rules';
import { ReviewCard } from '../../review/components/ReviewCard';
import { transferRowSubtitle } from '../../transfers/transferLabels';
import { SmsSyncError } from '../../sms-sync/syncSms';
import { runSmsSync, useSyncRunStore } from '../../sms-sync/syncRunner';
import type { SyncWindow } from '../../../domain/settings/smsSyncStart.rules';
import { formatSyncToast } from '../../sms-sync/syncToast';
import { greetingFor } from '../../profile/utils/greeting';
import { ProfileSettingsSheet } from '../../profile/components/ProfileSettingsSheet';
import { UncategorisedCard } from '../../categories/components/UncategorisedCard';
import { DueBillsBanner } from '../../bills/components/DueBillsBanner';
import { UpcomingCard } from '../../upcoming/components/UpcomingCard';
import { BudgetCard } from '../../budgets/components/BudgetCard';
import { IouCard } from '../../iou/components/IouCard';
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
import { readerHintVisible, rescanWindow, useSmsReaderStore } from '../../sms-sync/smsReaderStore';
import { ReaderUpgradeHint } from '../components/ReaderUpgradeHint';
import { LastReadBanner } from '../components/LastReadBanner';
import { lastReadBannerVisible, staleReadDays } from '../../sms-sync/lastRead';
import { NewAccountsEntry } from '../components/NewAccountsEntry';
import { newAccountsWindow, useNewAccountsStore } from '../../sms-sync/newAccountsStore';
import { useSuggestionSession } from '../../sms-sync/suggestionSession';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export function HomeScreen() {
  const pal = useColors();
  const styles = useMemo(() => makeStyles(pal), [pal]);
  const navigation = useNavigation<Nav>();
  const transactions = useTransactionsStore(state => state.transactions);
  const accounts = useTransactionsStore(useShallow(selectActiveAccounts));
  const allAccounts = useTransactionsStore(state => state.accounts);
  const approve = useTransactionsStore(state => state.approve);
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

  const fastApprovablePending = pending.filter(t => canFastApprove(t.confidenceScore)).slice(0, 2);
  const recent = approved.slice(0, 4);

  /**
   * Normal Sync, or (R4b) a Settings gap scan: `gap.window` is scanned and
   * `gap.onCompleted` (save the new start) runs only if the scan finished.
   */
  /**
   * R5: re-read the whole R4b window (sync start → now) with reader v2.
   * Dedup by sourceReferenceHash: items already recorded are never touched;
   * new ones land in Pending. The sync cursor does not move.
   */
  async function handleRescan() {
    const start = useTransactionsStore.getState().smsSyncStartAt;
    await handleSyncSms({
      window: rescanWindow(start, Date.now()),
      kind: 'rescan',
      onCompleted: () => useSmsReaderStore.getState().markReaderSeen(),
    });
  }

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

  async function handleSyncSms(gap?: {
    window: SyncWindow;
    onCompleted: () => Promise<void>;
    kind?: 'rescan' | 'gap';
  }) {
    try {
      const result = await runSmsSync(gap ? { window: gap.window, kind: gap.kind } : {});
      if (!result) {
        ToastAndroid.show('A scan is already running.', ToastAndroid.SHORT);
        return;
      }
      if (result.declined) return;
      if (gap) {
        if (result.cancelled) {
          ToastAndroid.show(
            gap.kind === 'rescan' || gap.kind === 'gap'
              ? formatSyncToast(result)
              : `${formatSyncToast(result)} · start date not changed`,
            ToastAndroid.LONG,
          );
        } else {
          await gap.onCompleted();
          ToastAndroid.show(formatSyncToast(result), ToastAndroid.LONG);
        }
      } else {
        ToastAndroid.show(formatSyncToast(result), ToastAndroid.LONG);
      }
      if (result.suggestions.length > 0) {
        navigation.navigate('SmsSuggestions', { runId: result.suggestionRunId });
      }
    } catch (error) {
      if (error instanceof SmsSyncError) {
        if (error.code === 'permission-denied') {
          showDialog({
            title: 'SMS permission needed',
            message:
              'Allow SMS access to sync transactions. You can grant it the next time you tap Sync SMS.',
            icon: 'message-lock-outline',
            actions: [{ label: 'OK', variant: 'primary' }],
          });
        } else if (error.code === 'permission-permanently-denied') {
          showDialog({
            title: 'SMS permission blocked',
            message:
              'SMS access was denied with "Don\'t ask again". To enable it, open Settings and allow SMS permission for Tracker.',
            icon: 'shield-alert-outline',
            actions: [
              { label: 'Cancel', variant: 'ghost' },
              { label: 'Open Settings', variant: 'primary', onPress: () => Linking.openSettings() },
            ],
          });
        } else if (error.code === 'no-accounts') {
          showDialog({
            title: 'Add an account first',
            message: 'Add a money source before syncing SMS.',
            icon: 'wallet-plus-outline',
            actions: [
              { label: 'Cancel', variant: 'ghost' },
              { label: 'Go to Accounts', variant: 'primary', onPress: () => navigation.navigate('Accounts') },
            ],
          });
        } else {
          ToastAndroid.show('Sync failed — please try again.', ToastAndroid.LONG);
        }
      } else {
        ToastAndroid.show('Sync failed — please try again.', ToastAndroid.LONG);
      }
    }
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
        <Pressable
          style={({ pressed }) => [styles.greetingRow, pressed && styles.pressed]}
          onPress={() => setSettingsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${greeting}. Edit profile and approval settings`}
          testID="home-greeting">
          <View style={styles.avatar}>
            {avatarInitial ? (
              <Text style={styles.avatarText}>{avatarInitial}</Text>
            ) : (
              <Icon name="account-outline" size={22} color={pal.onPrimaryContainer} />
            )}
          </View>
          <View style={styles.greetingTextWrap}>
            <Text style={styles.greeting}>{greeting}</Text>
            <Text style={styles.dateLine}>{formatMonthYear(now)}</Text>
          </View>
          <Icon name="pencil-outline" size={20} color={pal.outline} />
        </Pressable>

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

      <NewAccountsEntry count={newAccountRows.length} onPress={() => openNewAccounts()} />

      <UncategorisedCard onPress={() => navigation.navigate('Uncategorised')} />

      <DueBillsBanner onPress={() => navigation.navigate('Bills')} />

      <ReviewCard onPress={() => navigation.navigate('Review')} />

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>Pending Approval</Text>
            <View style={styles.waitingBadge}>
              <Text style={styles.waitingBadgeText}>{pending.length} waiting</Text>
            </View>
          </View>
          <Text style={styles.seeAll} onPress={() => navigation.navigate('Pending')}>
            See All →
          </Text>
        </View>

        <View style={styles.infoBanner}>
          <Icon name="message-text-outline" size={18} color={pal.onSurfaceVariant} />
          <Text style={styles.infoBannerText}>
            Detected from SMS & UPI. Approve before recording.
          </Text>
        </View>

        {fastApprovablePending.map(transaction => (
          <PendingTransactionCard
            key={transaction.id}
            transaction={transaction}
            onApprove={t => approve(t.id)}
            onReview={t => navigation.navigate('TransactionDetail', { transactionId: t.id })}
          />
        ))}
      </View>

      <UpcomingCard onPress={() => navigation.navigate('Upcoming')} />

      <BudgetCard onPress={() => navigation.navigate('Budgets')} />

      <IouCard onPress={() => navigation.navigate('People')} />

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
          <Text style={styles.sectionTitle}>Recent Transactions</Text>
          <Text style={styles.seeAll} onPress={() => navigation.navigate('Transactions')}>
            View All
          </Text>
        </View>

        {recent.map(transaction => {
          const visual = getCategoryVisual(
            transaction.categoryId,
            categories.find(c => c.id === transaction.categoryId), pal);
          return (
            <TransactionRow
              key={transaction.id}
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
              icon={<Icon name={visual.icon} size={22} color={visual.iconColor} />}
              onPress={() =>
                navigation.navigate('TransactionDetail', { transactionId: transaction.id })
              }
            />
          );
        })}
        </View>
      </ScrollView>
      <ProfileSettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenActivity={() => {
          setSettingsOpen(false);
          navigation.navigate('Activity');
        }}
        onOpenCategories={() => {
          setSettingsOpen(false);
          navigation.navigate('Categories');
        }}
        onOpenBills={() => {
          setSettingsOpen(false);
          navigation.navigate('Bills');
        }}
        onOpenBudgets={() => {
          setSettingsOpen(false);
          navigation.navigate('Budgets');
        }}
        onOpenPeople={() => {
          setSettingsOpen(false);
          navigation.navigate('People');
        }}
        onScanGap={(window, onCompleted) => {
          setSettingsOpen(false);
          handleSyncSms({ window, onCompleted });
        }}
        onOpenBackup={() => {
          setSettingsOpen(false);
          navigation.navigate('Backup');
        }}
        onOpenRestore={() => {
          setSettingsOpen(false);
          navigation.navigate('Restore');
        }}
        onRescan={() => {
          setSettingsOpen(false);
          handleRescan();
        }}
        onOpenNotUnderstood={() => {
          setSettingsOpen(false);
          navigation.navigate('NotUnderstood');
        }}
        onOpenIgnoredAccounts={() => {
          setSettingsOpen(false);
          navigation.navigate('IgnoredAccounts');
        }}
        onReplayTour={() => {
          setSettingsOpen(false);
          scrollRef.current?.scrollTo({ y: 0, animated: false });
          replayTour();
        }}
      />
    </SafeAreaView>
  );
}

const makeStyles = (pal: ColorTokens) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: pal.surface,
  },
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
  pressed: {
    opacity: 0.7,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: pal.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.headlineSm,
    color: pal.onPrimaryContainer,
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
