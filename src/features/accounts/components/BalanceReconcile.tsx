import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../../shared/icons';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { showDialog } from '../../../shared/ui';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { Account } from '../../../domain/accounts/account.types';
import {
  differenceDirection,
  formatAsOf,
  isDifferenceDismissed,
  prefillForDifference,
  reconcileBalance,
} from '../../../domain/accounts/accountReconcile';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { ReconcilePrefill } from '../../../app/navigation/routes';
import { usePendingDuplicateIds } from '../hooks/usePendingDuplicateIds';

/**
 * R6: the bank-SMS balance of an account, how far Tracker is from it, and the
 * three explicit ways to act. Nothing here changes a balance on its own — only
 * the "Use bank balance" confirm writes the (existing) user anchor; "Add
 * missing transaction" opens a PRE-FILLED Add Record that saves as PENDING;
 * "Dismiss" hides the difference for this snapshot only. Every amount goes
 * through formatRupeesFromMinor, so redaction masks it.
 */
export function BalanceReconcile({
  account,
  transactions,
  now,
  onAddMissing,
}: {
  account: Account;
  transactions: Parameters<typeof reconcileBalance>[1];
  now: Date;
  onAddMissing: (prefill: ReconcilePrefill) => void;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const skipPendingIds = usePendingDuplicateIds();
  const result = reconcileBalance(account, transactions, account.id, skipPendingIds);
  if (!result) return null;

  const { bankMinor, diffMinor, asOf } = result;
  const direction = differenceDirection(diffMinor);
  const showDifference = direction !== 'none' && !isDifferenceDismissed(account);
  const id = account.id;

  function confirmUseBankBalance() {
    showDialog({
      title: 'Use bank balance?',
      message: `${account.name} will show ${formatRupeesFromMinor(bankMinor, {
        showPaise: true,
      })} as of ${formatAsOf(asOf, now)}, and later transactions keep adding to it. Earlier ones stay in history but stop counting toward the balance. You can set it again any time.`,
      icon: 'bank-check',
      actions: [
        { label: 'Cancel', variant: 'ghost' },
        {
          label: 'Use bank balance',
          variant: 'primary',
          onPress: async () => {
            await useTransactionsStore.getState().applyBankBalance(id);
          },
        },
      ],
    });
  }

  function addMissing() {
    const prefill = prefillForDifference(diffMinor);
    if (prefill) onAddMissing({ accountId: id, ...prefill });
  }

  const asOfLabel = formatAsOf(asOf, now);

  // No difference → a plain muted one-liner (no warning banner).
  if (!showDifference) {
    return (
      <View style={styles.plainRow} testID={`bank-sms-${id}`}>
        <Icon name="message-text-outline" size={14} color={c.outline} />
        <Text style={styles.plainLine} numberOfLines={1}>
          {`Bank SMS: ${formatRupeesFromMinor(bankMinor, { showPaise: true })} · ${asOfLabel}`}
        </Text>
      </View>
    );
  }

  // Difference → amber banner with the two actions.
  return (
    <View style={styles.banner} testID={`bank-sms-${id}`}>
      <View style={styles.bannerLeft} testID={`balance-difference-${id}`}>
        <Icon name="alert-outline" size={16} color={c.pendingFg} />
        <Text style={styles.bannerText} numberOfLines={1}>
          {`Bank SMS: ${formatRupeesFromMinor(bankMinor, { showPaise: true })} · Chittaa shows ${
            direction === 'higher' ? 'more' : 'less'
          }`}
        </Text>
      </View>
      <View style={styles.bannerActions}>
        <Pressable
          onPress={confirmUseBankBalance}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          style={({ pressed }) => [styles.useBank, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Use bank balance"
          testID={`use-bank-balance-${id}`}>
          <Text style={styles.useBankLabel}>Use bank</Text>
        </Pressable>
        <Pressable
          onPress={addMissing}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          style={({ pressed }) => [styles.addTxn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Add missing transaction"
          testID={`add-missing-${id}`}>
          <Text style={styles.addTxnLabel}>+ Add txn</Text>
        </Pressable>
        {/* Hide this difference until the next bank SMS (D-e3): the bank figure
            can be wrong or out of date, so the user is never forced to act. */}
        <Pressable
          onPress={() => {
            useTransactionsStore.getState().dismissBalanceDifference(id).catch(() => undefined);
          }}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          style={({ pressed }) => [styles.dismiss, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Dismiss this difference"
          testID={`dismiss-difference-${id}`}>
          <Icon name="close" size={16} color={c.onSurfaceVariant} />
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    plainRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
    plainLine: { ...typography.labelMd, color: c.outline, flexShrink: 1 },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderRadius: radii.default,
      backgroundColor: c.pendingBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.pendingFg,
    },
    bannerLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    bannerText: { ...typography.labelMd, color: c.onSurface, flexShrink: 1 },
    bannerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
    useBank: {
      height: 32,
      paddingHorizontal: spacing.sm,
      justifyContent: 'center',
      borderRadius: radii.full,
      backgroundColor: c.surfaceContainerLowest,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
    },
    useBankLabel: { ...typography.labelMd, color: c.onSurface },
    addTxn: {
      height: 32,
      paddingHorizontal: spacing.sm,
      justifyContent: 'center',
      borderRadius: radii.full,
      backgroundColor: c.tertiaryContainer,
    },
    addTxnLabel: { ...typography.labelMd, color: c.onTertiaryContainer },
    dismiss: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.full,
    },
    pressed: { opacity: 0.7 },
  });
