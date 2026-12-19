import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CompositeNavigationProp, RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { PendingTransactionCard } from '../components/PendingTransactionCard';
import { TransactionDetailContent } from '../../transactions/components/TransactionDetailContent';
import { BottomSheet, Button, Chip, showDialog, showSnackbar } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { spacing, typography, useColors, ColorTokens } from '../../../theme';
import { useShallow } from 'zustand/react/shallow';
import { useTransactionsStore, selectPending } from '../../transactions/state/transactionsStore';
import { Transaction } from '../../../domain/transactions/transaction.types';
import { accountDisplayLabel } from '../../../domain/accounts/account.rules';
import { MainTabParamList, RootStackParamList } from '../../../app/navigation/routes';
import { ReviewSections } from '../../review/components/ReviewSections';
import {
  approveAllConfirmTitle,
  approveAllEligible,
  approvedSnackbarText,
  autoApproveButtonState,
  autoApproveConfirmTitle,
  autoApproveEligible,
  groupPendingByAccount,
} from '../pendingGroups';
import { useRedacted } from '../../../shared/privacy/redaction';
import { useSmsReaderStore, visibleUnparsed } from '../../sms-sync/smsReaderStore';
import { openMeaningIds } from '../../../domain/meaning/meaning.rules';

type Filter = 'all' | 'expense' | 'income';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Pending'>,
  NativeStackNavigationProp<RootStackParamList>
>;
type Route = RouteProp<MainTabParamList, 'Pending'>;

export function PendingScreen() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const pending = useTransactionsStore(useShallow(selectPending));
  const accounts = useTransactionsStore(state => state.accounts);
  const approvalMode = useTransactionsStore(state => state.approvalMode);
  const threshold = useTransactionsStore(state => state.autoApproveThreshold);
  const approve = useTransactionsStore(state => state.approve);
  const reject = useTransactionsStore(state => state.reject);
  const refresh = useTransactionsStore(state => state.refresh);
  const transactions = useTransactionsStore(state => state.transactions);
  const transferDismissals = useTransactionsStore(state => state.transferDismissals);
  const duplicateDismissals = useTransactionsStore(state => state.duplicateDismissals);
  // R5e: items with an open money meaning wait for a quick check.
  const meaningSuggestions = useTransactionsStore(state => state.meaningSuggestions);
  const openMeaning = useMemo(() => openMeaningIds(meaningSuggestions), [meaningSuggestions]);
  // R5: "N not understood" link (counts only).
  const unparsedRows = useSmsReaderStore(state => state.unparsed);
  const notUnderstoodCount = useMemo(
    () => visibleUnparsed(unparsedRows, transactions).length,
    [unparsedRows, transactions],
  );

  const [filter, setFilter] = useState<Filter>('all');
  const [accountFilter, setAccountFilter] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<Transaction | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [approving, setApproving] = useState(false);
  // R2b: the Add/Link snackbar's "View" opens Pending filtered to that account.
  const paramAccountId = route.params?.accountId;
  const focusKey = route.params?.focusKey;
  useEffect(() => {
    if (paramAccountId) {
      setAccountFilter(paramAccountId);
      setFilter('all');
    }
  }, [paramAccountId, focusKey]);

  const scoped = useMemo(
    () => (accountFilter ? pending.filter(t => t.accountId === accountFilter) : pending),
    [pending, accountFilter],
  );
  const expenseCount = scoped.filter(t => t.type === 'expense').length;
  const incomeCount = scoped.filter(t => t.type === 'income').length;

  const visible = useMemo(() => {
    if (filter === 'all') return scoped;
    return scoped.filter(t => t.type === filter);
  }, [scoped, filter]);

  // R4c: account labels (last-4) are masked in the feedback screenshot.
  const redacted = useRedacted();
  const sections = useMemo(
    () => groupPendingByAccount(visible, accounts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, accounts, redacted],
  );
  const autoState = autoApproveButtonState(approvalMode, threshold, visible, openMeaning);
  // R4b: "Approve all N" — visible items not in a possible transfer/duplicate pair.
  // R5e: … and without an open money meaning ("N need a quick check").
  const approveAllTargets = useMemo(
    () =>
      approveAllEligible(visible, transactions, accounts, transferDismissals, duplicateDismissals, openMeaning),
    [visible, transactions, accounts, transferDismissals, duplicateDismissals, openMeaning],
  );
  const needCheck = useMemo(
    () => visible.filter(t => t.status === 'pending' && openMeaning.has(t.id)).length,
    [visible, openMeaning],
  );
  const filteredAccount = accountFilter ? accounts.find(a => a.id === accountFilter) : undefined;

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  function confirmAutoApprove() {
    const targets = autoApproveEligible(visible, approvalMode, threshold, openMeaning);
    if (targets.length === 0) return;
    showDialog({
      title: autoApproveConfirmTitle(targets.length, autoState.threshold),
      message: 'They will count toward your balances. Lower-confidence items stay in Pending.',
      icon: 'lightning-bolt',
      actions: [
        { label: 'Cancel', variant: 'ghost' },
        {
          label: 'Approve',
          variant: 'primary',
          onPress: async () => {
            setApproving(true);
            try {
              const { autoApproveThreshold } = useTransactionsStore.getState();
              let approved = 0;
              for (const t of targets) {
                await approve(t.id, {
                  confidence: t.confidenceScore ?? 0,
                  threshold: autoApproveThreshold,
                  actor: 'user',
                });
                const after = useTransactionsStore
                  .getState()
                  .transactions.find(x => x.id === t.id);
                if (after?.status === 'approved') approved++;
              }
              showSnackbar({
                message: `Approved ${approved} transaction${approved === 1 ? '' : 's'}`,
              });
            } finally {
              setApproving(false);
            }
          },
        },
      ],
    });
  }

  function confirmApproveAll() {
    const targets = approveAllTargets.map(t => t.id);
    if (targets.length === 0) return;
    showDialog({
      title: approveAllConfirmTitle(targets.length),
      message:
        'They will count toward your balances. Possible transfers, duplicates and items that need a quick check stay in Pending. You can undo for 5 seconds.',
      icon: 'check-all',
      actions: [
        { label: 'Cancel', variant: 'ghost' },
        {
          label: 'Approve all',
          variant: 'primary',
          onPress: async () => {
            setApproving(true);
            try {
              const store = useTransactionsStore.getState();
              const snapshots = await store.approveAll(targets);
              if (snapshots.length === 0) {
                if (needCheck > 0) showSnackbar({ message: approvedSnackbarText(0, needCheck) });
                return;
              }
              showSnackbar({
                message: approvedSnackbarText(snapshots.length, needCheck),
                actionLabel: 'Undo',
                onAction: async () => {
                  await useTransactionsStore.getState().undoApprovals(snapshots);
                },
              });
            } finally {
              setApproving(false);
            }
          },
        },
      ],
    });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Pending Transactions</Text>
        <Pressable
          onPress={handleRefresh}
          disabled={refreshing}
          style={styles.refreshButton}
          accessibilityRole="button"
          accessibilityLabel="Refresh"
          testID="pending-refresh">
          <Icon name="refresh" size={24} color={c.onSurface} />
        </Pressable>
      </View>

      <SectionList
        sections={sections}
        extraData={redacted}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[c.primary]}
          />
        }
        ListHeaderComponent={
          <>
            <Text style={styles.subtitle}>
              Review detected transactions before adding them to your records.
            </Text>

            {notUnderstoodCount > 0 ? (
              <Pressable
                onPress={() => navigation.navigate('NotUnderstood')}
                accessibilityRole="button"
                accessibilityLabel={`${notUnderstoodCount} messages not understood. Review`}
                testID="pending-not-understood"
                style={({ pressed }) => [styles.notUnderstood, pressed && styles.notUnderstoodPressed]}>
                <Icon name="message-question-outline" size={18} color={c.onSurfaceVariant} />
                <Text style={styles.notUnderstoodText}>
                  {notUnderstoodCount} not understood
                </Text>
                <Text style={styles.notUnderstoodLink}>Review ›</Text>
              </Pressable>
            ) : null}

            <View style={styles.statusStrip}>
              <Icon name="lightning-bolt" size={16} color={c.primary} />
              <Text style={styles.statusText}>
                {pending.length} waiting · parsed from SMS/UPI
              </Text>
            </View>

            {visible.length > 0 ? (
              <View style={styles.autoWrap}>
                <Button
                  label={`Approve all ${approveAllTargets.length}`}
                  variant="primary"
                  disabled={approveAllTargets.length === 0 || approving}
                  onPress={confirmApproveAll}
                  icon={<Icon name="check-all" size={16} color={c.onPrimary} />}
                  testID="pending-approve-all"
                />
              </View>
            ) : null}

            {autoState.visible ? (
              <View style={styles.autoWrap}>
                <Button
                  label={`Auto-approve (${autoState.count})`}
                  variant="brand"
                  disabled={autoState.disabled || approving}
                  loading={approving}
                  onPress={confirmAutoApprove}
                  icon={<Icon name="lightning-bolt" size={16} color={c.obsidian} />}
                  testID="pending-auto-approve"
                />
                {autoState.hint ? (
                  <Text style={styles.autoHint} testID="pending-auto-approve-hint">
                    {autoState.hint}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View style={styles.filterRow}>
              {accountFilter ? (
                <Pressable
                  onPress={() => setAccountFilter(null)}
                  style={styles.chipHit}
                  accessibilityRole="button"
                  accessibilityLabel="Show all accounts">
                  <Chip
                    label={`${accountDisplayLabel(filteredAccount)} ✕`}
                    tone="active"
                  />
                </Pressable>
              ) : null}
              <Pressable onPress={() => setFilter('all')} style={styles.chipHit}>
                <Chip label={`All ${scoped.length}`} tone={filter === 'all' ? 'active' : 'neutral'} />
              </Pressable>
              <Pressable onPress={() => setFilter('expense')} style={styles.chipHit}>
                <Chip label={`Expenses ${expenseCount}`} tone={filter === 'expense' ? 'active' : 'neutral'} />
              </Pressable>
              <Pressable onPress={() => setFilter('income')} style={styles.chipHit}>
                <Chip label={`Income ${incomeCount}`} tone={filter === 'income' ? 'active' : 'neutral'} />
              </Pressable>
            </View>

            {/* R3a transfers + R3b possible duplicates (pending OR approved pairs). */}
            <ReviewSections accountId={accountFilter} />
          </>
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader} testID="pending-section-header">
            {section.title}
          </Text>
        )}
        renderItem={({ item, index, section }) => {
          const isFirst = index === 0;
          const isLast = index === section.data.length - 1;
          return (
            <View
              style={[
                styles.queueCard,
                isFirst && styles.queueCardFirst,
                isLast && styles.queueCardLast,
              ]}>
              {!isFirst ? <View style={styles.rowDivider} /> : null}
              <PendingTransactionCard
                bare
                transaction={item}
                onApprove={t => approve(t.id)}
                onReview={setReviewing}
              />
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon name="check-circle-outline" size={40} color={c.outlineVariant} />
            <Text style={styles.emptyText}>
              {accountFilter
                ? 'Nothing pending for this account.'
                : 'Nothing pending — detected transactions will appear here.'}
            </Text>
          </View>
        }
      />

      <BottomSheet visible={reviewing !== null} onClose={() => setReviewing(null)}>
        {reviewing ? (
          <TransactionDetailContent
            transaction={reviewing}
            variant="sheet"
            onApprove={t => {
              approve(t.id);
              setReviewing(null);
            }}
            onReject={t => {
              reject(t.id);
              setReviewing(null);
            }}
            onEdit={t => {
              setReviewing(null);
              navigation.navigate('EditTransaction', { transactionId: t.id });
            }}
          />
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  notUnderstood: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    borderRadius: 12,
    backgroundColor: c.surfaceContainerLow,
  },
  notUnderstoodPressed: {
    opacity: 0.7,
  },
  notUnderstoodText: {
    ...typography.labelLg,
    color: c.onSurface,
    flex: 1,
  },
  notUnderstoodLink: {
    ...typography.labelLg,
    color: c.primary,
  },
  screen: {
    flex: 1,
    backgroundColor: c.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.screen,
    paddingRight: spacing.xs,
    paddingTop: spacing.sm,
  },
  refreshButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: spacing.screen,
    paddingTop: 0,
    paddingBottom: spacing.xl * 2,
  },
  title: {
    ...typography.headlineLgMobile,
    color: c.onSurface,
    flex: 1,
  },
  subtitle: {
    ...typography.bodyMd,
    color: c.outline,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  statusText: {
    ...typography.labelMd,
    color: c.onSurfaceVariant,
  },
  autoWrap: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  autoHint: {
    ...typography.bodyMd,
    color: c.outline,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.sm,
    marginBottom: spacing.xs,
  },
  chipHit: {
    minHeight: 48,
    justifyContent: 'center',
  },
  sectionHeader: {
    ...typography.labelLg,
    color: c.onSurfaceVariant,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  // Dense grouped queue: one card per account, rows split by inset hairlines.
  queueCard: {
    backgroundColor: c.surfaceContainerLow,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: c.outlineVariant,
    paddingHorizontal: spacing.md,
  },
  queueCardFirst: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  queueCardLast: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    marginBottom: spacing.sm,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: c.outlineVariant,
    marginLeft: 48 + spacing.md,
  },
  empty: {
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyText: {
    ...typography.bodyMd,
    color: c.outline,
    textAlign: 'center',
  },
});
