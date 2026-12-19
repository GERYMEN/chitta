import React, { useMemo } from 'react';
import { GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { AmountText } from '../AmountText';
import { TransactionStatus, TransactionType } from '../../../domain/transactions/transaction.types';
import { redactText, useRedacted } from '../../privacy/redaction';
import { formatRupeesFromMinor } from '../../utils/currency';
import type { RowBalance } from '../../../domain/accounts/runningBalance';

export interface TransactionRowProps {
  merchantName: string;
  /** e.g. "Food & Dining · Today, 1:15 PM" or "Bank · 9:15 AM · High confidence". */
  subtitle: string;
  amountMinor: number;
  type: TransactionType;
  status: TransactionStatus;
  /** Leading 48px avatar/icon badge. */
  icon: React.ReactNode;
  onPress?: (event: GestureResponderEvent) => void;
  testID?: string;
  /** R3b: small tag after the title, e.g. "Refund". */
  tag?: string | null;
  /** R14: balance after this transaction (bank figure, else tracked). */
  balance?: RowBalance | null;
}

const STATUS_LABEL: Record<TransactionStatus, string> = {
  approved: 'Approved',
  pending: 'Pending Review',
  rejected: 'Rejected',
  invalid: 'Could not process',
};

const statusTone = (c: ColorTokens): Record<TransactionStatus, string> => ({
  approved: c.approvedFg,
  pending: c.pendingFg,
  rejected: c.rejectedFg,
  invalid: c.failedFg,
});

export function TransactionRow({
  merchantName,
  subtitle,
  amountMinor,
  type,
  status,
  icon,
  onPress,
  testID,
  tag = null,
  balance = null,
}: TransactionRowProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  // R4c: merchant / payee masked (amount via AmountText) in the feedback screenshot.
  useRedacted();
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && onPress && styles.pressed]}>
      <View style={styles.avatar}>{icon}</View>
      <View style={styles.middle}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>
            {redactText(merchantName)}
          </Text>
          {tag ? (
            <View style={styles.tag}>
              <Text style={styles.tagText}>{tag}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <View style={styles.trailing}>
        <AmountText amountMinor={amountMinor} type={type} variant="headlineSm" />
        {balance ? <BalanceLine balance={balance} testID={testID} styles={styles} c={c} /> : null}
        <Text style={[styles.status, { color: statusTone(c)[status] }]}>
          {STATUS_LABEL[status]}
        </Text>
      </View>
    </Pressable>
  );
}

function BalanceLine({
  balance,
  testID,
  styles,
  c,
}: {
  balance: RowBalance;
  testID?: string;
  styles: ReturnType<typeof makeStyles>;
  c: ColorTokens;
}) {
  const redacted = useRedacted();
  const differs = typeof balance.diffMinor === 'number' && balance.diffMinor !== 0;
  // Private mode: no sign either, or the mask would still say "overdrawn".
  const neg = !redacted && balance.amountMinor < 0;
  const money = formatRupeesFromMinor(Math.abs(balance.amountMinor));
  const text = `${balance.label} ${balance.estimated && !redacted ? '~' : ''}${neg ? '-' : ''}${money}`;
  return (
    <View
      style={styles.balanceRow}
      testID={testID ? `${testID}-balance` : 'transaction-row-balance'}
      accessibilityLabel={
        differs ? `${text}. The bank and Chittaa balances differ.` : undefined
      }>
      {differs ? <View style={[styles.balanceDot, { backgroundColor: c.pendingFg }]} /> : null}
      <Text style={[styles.balance, { color: differs ? c.pendingFg : c.outline }]}>{text}</Text>
    </View>
  );
}

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radii.full,
    backgroundColor: c.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: {
    flex: 1,
    marginLeft: spacing.md,
    marginRight: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  title: {
    ...typography.headlineSm,
    fontSize: 16,
    color: c.onSurface,
    flexShrink: 1,
  },
  tag: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
    borderRadius: radii.full,
    backgroundColor: c.approvedBg,
  },
  tagText: {
    ...typography.labelSm,
    color: c.primary,
  },
  subtitle: {
    ...typography.bodyMd,
    color: c.outline,
    marginTop: 2,
  },
  trailing: {
    alignItems: 'flex-end',
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  balanceDot: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
    marginRight: spacing.xs,
  },
  balance: {
    ...typography.labelSm,
  },
  status: {
    ...typography.labelMd,
    marginTop: 2,
    textTransform: 'uppercase',
  },
});
