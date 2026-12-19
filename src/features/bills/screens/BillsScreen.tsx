import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, BottomSheet, showDialog, showSnackbar } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { HeaderBackButton, HeaderSpacer } from '../../../shared/ui/HeaderBackButton';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { RootStackParamList } from '../../../app/navigation/routes';
import { useBillsStore, BillPaidPrior } from '../state/billsStore';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { Bill } from '../../../domain/bills/bill.types';
import { billSections, remainingMinor } from '../../../domain/bills/bill.rules';
import { accountDisplayLabel } from '../../../domain/accounts/account.rules';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { BILL_KIND_LABEL, dueLabel } from '../billLabels';
import { useNow } from '../../../shared/hooks/useNow';
import { Transaction } from '../../../domain/transactions/transaction.types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function BillsScreen() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const navigation = useNavigation<Nav>();
  const bills = useBillsStore(state => state.bills);
  const refresh = useBillsStore(state => state.refresh);
  const markPaid = useBillsStore(state => state.markPaid);
  const undoMarkPaid = useBillsStore(state => state.undoMarkPaid);
  const dismiss = useBillsStore(state => state.dismiss);
  const undoDismiss = useBillsStore(state => state.undoDismiss);
  const acceptSuggestion = useBillsStore(state => state.acceptSuggestion);
  const undoAcceptSuggestion = useBillsStore(state => state.undoAcceptSuggestion);
  const accounts = useTransactionsStore(state => state.accounts);
  const transactions = useTransactionsStore(state => state.transactions);
  const now = useNow(bills.length);
  const [linkFor, setLinkFor] = useState<Bill | null>(null);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
    }, [refresh]),
  );
  useEffect(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  const sections = useMemo(() => billSections(bills, now), [bills, now]);

  const accountLabel = (accountId: string | null): string | null =>
    accountId ? accountDisplayLabel(accounts.find(a => a.id === accountId)) : null;

  async function onMarkPaid(bill: Bill) {
    const prior: BillPaidPrior = await markPaid(bill, {
      addMinor: remainingMinor(bill),
      transactionId: null,
      force: true,
    });
    showSnackbar({
      message: 'Marked as paid',
      actionLabel: 'Undo',
      onAction: () => undoMarkPaid(prior),
    });
  }

  async function onAcceptSuggestion(bill: Bill) {
    await acceptSuggestion(bill);
    showSnackbar({
      message: 'Added to your bills',
      actionLabel: 'Undo',
      onAction: () => undoAcceptSuggestion(bill),
    });
  }

  async function onDismiss(bill: Bill) {
    await dismiss(bill);
    showSnackbar({
      message: bill.status === 'suggested' ? 'Suggestion dismissed' : 'Bill dismissed',
      actionLabel: 'Undo',
      onAction: () => undoDismiss(bill),
    });
  }

  function confirmMarkPaid(bill: Bill) {
    showDialog({
      title: 'Mark as paid?',
      message: `Mark "${bill.payee}" as paid. You can undo this.`,
      icon: 'file-check-outline',
      actions: [
        { label: 'Cancel', variant: 'ghost' },
        { label: 'Mark paid', variant: 'primary', onPress: () => onMarkPaid(bill) },
      ],
    });
  }

  async function onLinkPayment(bill: Bill, txn: Transaction) {
    setLinkFor(null);
    const prior = await markPaid(bill, {
      addMinor: txn.amountMinor,
      transactionId: txn.id,
      force: false,
    });
    showSnackbar({
      message: 'Payment linked',
      actionLabel: 'Undo',
      onAction: () => undoMarkPaid(prior),
    });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <HeaderBackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>Bills & dues</Text>
        <HeaderSpacer />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Button
          label="Add bill"
          variant="brand"
          onPress={() => navigation.navigate('AddBill')}
          icon={<Icon name="plus" size={18} color={c.onObsidian} />}
          style={styles.addButton}
        />

        {bills.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No bills yet. Card statements and biller SMS show up here as suggestions for you to add, or add one above.</Text>
          </View>
        ) : null}

        {sections.suggested.length > 0 ? (
          <View style={styles.section} testID="bills-suggested">
            <Text style={styles.sectionTitle}>Suggested from SMS ({sections.suggested.length})</Text>
            <Text style={styles.suggestHint}>
              Found in your bank SMS. Nothing is added until you tap Add to bills.
            </Text>
            <View style={styles.groupCard}>
              {sections.suggested.map((bill, index) => {
                const account = accountLabel(bill.accountId);
                return (
                  <View key={bill.id} testID={`bill-suggestion-${bill.id}`}>
                    {index > 0 ? <View style={styles.rowDivider} /> : null}
                    <View style={styles.billRow}>
                      <View style={styles.billTopRow}>
                        <Text style={styles.payee} numberOfLines={1}>
                          {bill.payee}
                        </Text>
                        <Text style={styles.amount}>{formatRupeesFromMinor(bill.amountDueMinor)}</Text>
                      </View>
                      <Text style={styles.meta}>
                        {BILL_KIND_LABEL[bill.kind]}
                        {account ? ` · ${account}` : ''}
                      </Text>
                      <Text style={styles.meta}>
                        {dueLabel(bill.dueDate)}
                        {bill.minDueMinor != null ? ` · Min ${formatRupeesFromMinor(bill.minDueMinor)}` : ''}
                      </Text>
                      <View style={styles.actionsRow}>
                        <BillAction
                          label="Add to bills"
                          icon="plus"
                          onPress={() => onAcceptSuggestion(bill)}
                          testID={`bill-suggestion-add-${bill.id}`}
                        />
                        <BillAction
                          label="Dismiss"
                          icon="close"
                          onPress={() => onDismiss(bill)}
                          testID={`bill-suggestion-dismiss-${bill.id}`}
                        />
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        <Section title="Overdue" bills={sections.overdue} tone="overdue" {...{ accountLabel, navigation, onMarkPaid: confirmMarkPaid, onDismiss, onLink: setLinkFor }} />
        <Section title="Due soon" bills={sections.dueSoon} {...{ accountLabel, navigation, onMarkPaid: confirmMarkPaid, onDismiss, onLink: setLinkFor }} />
        <Section title="Later" bills={sections.later} {...{ accountLabel, navigation, onMarkPaid: confirmMarkPaid, onDismiss, onLink: setLinkFor }} />
        <Section title="Paid & dismissed" bills={sections.paidDismissed} muted {...{ accountLabel, navigation, onMarkPaid: confirmMarkPaid, onDismiss, onLink: setLinkFor }} />
      </ScrollView>

      <LinkPaymentSheet
        bill={linkFor}
        transactions={transactions}
        onClose={() => setLinkFor(null)}
        onPick={onLinkPayment}
      />
    </SafeAreaView>
  );
}

function Section({
  title,
  bills,
  tone,
  muted,
  accountLabel,
  navigation,
  onMarkPaid,
  onDismiss,
  onLink,
}: {
  title: string;
  bills: Bill[];
  tone?: 'overdue';
  muted?: boolean;
  accountLabel: (id: string | null) => string | null;
  navigation: Nav;
  onMarkPaid: (bill: Bill) => void;
  onDismiss: (bill: Bill) => void;
  onLink: (bill: Bill) => void;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  if (bills.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, tone === 'overdue' && styles.overdueText]}>
        {title} ({bills.length})
      </Text>
      <View style={styles.groupCard}>
        {bills.map((bill, index) => {
          const account = accountLabel(bill.accountId);
          const done = bill.status !== 'open';
          return (
            <View key={bill.id}>
              {index > 0 ? <View style={styles.rowDivider} /> : null}
              <View style={styles.billRow}>
                <View style={styles.billTopRow}>
                  <Text style={[styles.payee, muted && styles.mutedText]} numberOfLines={1}>
                    {bill.payee}
                  </Text>
                  <Text style={[styles.amount, tone === 'overdue' && styles.overdueText]}>
                    {formatRupeesFromMinor(remainingMinor(bill))}
                  </Text>
                </View>
                <Text style={styles.meta}>
                  {BILL_KIND_LABEL[bill.kind]}
                  {account ? ` · ${account}` : ''}
                </Text>
                <Text style={[styles.meta, tone === 'overdue' && styles.overdueText]}>
                  {dueLabel(bill.dueDate)}
                  {bill.minDueMinor != null ? ` · Min ${formatRupeesFromMinor(bill.minDueMinor)}` : ''}
                  {bill.paidMinor > 0 ? ` · Paid ${formatRupeesFromMinor(bill.paidMinor)}` : ''}
                  {bill.status === 'paid' ? ' · Paid' : bill.status === 'dismissed' ? ' · Dismissed' : ''}
                </Text>
                {!done ? (
                  <View style={styles.actionsRow}>
                    <BillAction label="Mark paid" icon="check" onPress={() => onMarkPaid(bill)} />
                    <BillAction label="Link payment" icon="link-variant" onPress={() => onLink(bill)} />
                    {bill.source === 'manual' ? (
                      <BillAction
                        label="Edit"
                        icon="pencil-outline"
                        onPress={() => navigation.navigate('EditBill', { billId: bill.id })}
                      />
                    ) : null}
                    <BillAction label="Dismiss" icon="close" onPress={() => onDismiss(bill)} />
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function BillAction({
  label,
  icon,
  onPress,
  testID,
}: {
  label: string;
  icon: string;
  onPress: () => void;
  testID?: string;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <Pressable
      onPress={onPress}
      style={styles.action}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}>
      <Icon name={icon} size={16} color={c.primary} />
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

function LinkPaymentSheet({
  bill,
  transactions,
  onClose,
  onPick,
}: {
  bill: Bill | null;
  transactions: Transaction[];
  onClose: () => void;
  onPick: (bill: Bill, txn: Transaction) => void;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const candidates = useMemo(() => {
    if (!bill) return [];
    return transactions
      .filter(t => {
        if (t.status !== 'approved') return false;
        if (bill.kind === 'card_statement' || bill.kind === 'pay_later') {
          return t.type === 'transfer' && t.transferAccountId === bill.accountId;
        }
        return t.type === 'expense';
      })
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
      .slice(0, 30);
  }, [bill, transactions]);

  return (
    <BottomSheet visible={bill != null} onClose={onClose}>
      <Text style={styles.sheetTitle}>Link a payment</Text>
      {candidates.length === 0 ? (
        <Text style={styles.meta}>No matching approved transactions.</Text>
      ) : (
        <ScrollView style={styles.sheetList}>
          {candidates.map(t => (
            <Pressable
              key={t.id}
              onPress={() => bill && onPick(bill, t)}
              style={styles.sheetRow}
              accessibilityRole="button"
              accessibilityLabel={`Link ${t.merchantName}`}>
              <Text style={styles.sheetRowLabel} numberOfLines={1}>
                {t.merchantName}
              </Text>
              <Text style={styles.sheetRowAmount}>{formatRupeesFromMinor(t.amountMinor)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.surface },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  headerTitle: { ...typography.headlineSm, color: c.onSurface, flex: 1, textAlign: 'center' },
  content: { padding: spacing.screen, gap: spacing.md, paddingBottom: spacing.xl * 2 },
  addButton: {},
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { ...typography.bodyMd, color: c.outline, textAlign: 'center' },
  section: { gap: spacing.sm },
  sectionTitle: {
    ...typography.labelMd,
    color: c.outline,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginLeft: spacing.xs,
  },
  overdueText: { color: c.failedFg },
  suggestHint: { ...typography.bodyMd, color: c.outline, marginLeft: spacing.xs },
  // Dense grouped section: one card, bills split by inset hairlines.
  groupCard: {
    backgroundColor: c.surfaceContainerLow,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.outlineVariant,
    overflow: 'hidden',
  },
  billRow: { gap: spacing.xs, padding: spacing.md },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: c.outlineVariant,
  },
  billTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  payee: { ...typography.headlineSm, fontSize: 16, color: c.onSurface, flex: 1 },
  amount: { ...typography.headlineSm, fontSize: 16, color: c.onSurface },
  meta: { ...typography.bodyMd, color: c.outline },
  mutedText: { color: c.outline },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 48,
    paddingRight: spacing.sm,
  },
  actionLabel: { ...typography.labelLg, color: c.primary },
  sheetTitle: { ...typography.headlineSm, color: c.onSurface, marginBottom: spacing.sm },
  sheetList: { maxHeight: 320 },
  sheetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 48,
    borderRadius: radii.sm,
  },
  sheetRowLabel: { ...typography.bodyLg, color: c.onSurface, flex: 1 },
  sheetRowAmount: { ...typography.bodyLg, color: c.onSurface },
});
