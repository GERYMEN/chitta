import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, showDialog, showSnackbar } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { HeaderBackButton, HeaderSpacer } from '../../../shared/ui/HeaderBackButton';
import { avatarColorFor, radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { RootStackParamList } from '../../../app/navigation/routes';
import { redactText, useRedacted } from '../../../shared/privacy/redaction';
import { useNow } from '../../../shared/hooks/useNow';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { activeShares, daysUntilDue, dueLabel, isSettled, personNet } from '../../../domain/iou/iou.rules';
import { IouShare } from '../../../domain/iou/iou.types';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { SettleError, useIouStore } from '../state/iouStore';
import { RepaymentSheet } from '../components/RepaymentSheet';
import { ManualIouSheet } from '../components/ManualIouSheet';
import { EditIouSheet } from '../components/EditIouSheet';
import { initialsOf } from '../components/PersonBalanceCard';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const SETTLE_ERROR_TEXT: Record<SettleError, string> = {
  missing: 'That transaction is no longer there.',
  'not-linkable': 'That transaction cannot be linked (it is already linked or not approved).',
};

function fmtDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${d.toLocaleDateString('en-IN', { month: 'short' })} ${d.getFullYear()}`;
}
function fmtMonthYear(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('en-IN', { month: 'short' })} ${d.getFullYear()}`;
}

/**
 * R10 (D-f): one person's shares, styled to DESIGN.md "Vibrant Pulse". A contact
 * + net card (with lent / borrowed / last-settled sub-metrics), the active
 * splits as action cards (Edit / Mark paid / Delete, 5 s Undo), and a settlement
 * history that reveals old settled entries behind "Show settled".
 */
export function PersonIousScreen() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const navigation = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'PersonIous'>>();
  useRedacted();
  const personId = route.params.personId;
  const person = useIouStore(state => state.people.find(p => p.id === personId));
  const allShares = useIouStore(state => state.shares);
  const refresh = useIouStore(state => state.refresh);
  const settle = useIouStore(state => state.settle);
  const undoSettle = useIouStore(state => state.undoSettle);
  const remove = useIouStore(state => state.remove);
  const restore = useIouStore(state => state.restore);
  const transactions = useTransactionsStore(state => state.transactions);
  const now = useNow(allShares.length);
  const [showSettled, setShowSettled] = useState(false);
  const [repaying, setRepaying] = useState<IouShare | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<IouShare | null>(null);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
    }, [refresh]),
  );

  const mine = useMemo(() => allShares.filter(s => s.personId === personId), [allShares, personId]);
  const net = personNet(mine);
  const openShares = useMemo(() => mine.filter(s => !isSettled(s)), [mine]);
  const recentSettled = useMemo(() => activeShares(mine, now).filter(isSettled), [mine, now]);
  const allSettled = useMemo(() => mine.filter(isSettled), [mine]);
  const shownSettled = showSettled ? allSettled : recentSettled;
  const hiddenCount = allSettled.length - recentSettled.length;

  const metrics = useMemo(() => {
    let lent = 0;
    let borrowed = 0;
    let lastSettledAt: string | null = null;
    for (const s of mine) {
      if (s.direction === 'lent') lent += s.amountMinor;
      else borrowed += s.amountMinor;
      if (s.settledAt && (lastSettledAt == null || s.settledAt > lastSettledAt)) lastSettledAt = s.settledAt;
    }
    return { lent, borrowed, lastSettledAt };
  }, [mine]);

  const owedPositive = net >= 0;
  const tag = net === 0 ? 'Settled up' : owedPositive ? 'Owes you' : 'You owe';
  const displayName = person ? redactText(person.name) : 'Person';

  async function onSettle(share: IouShare, transactionId: string | null) {
    const result = await settle(share, transactionId);
    if (typeof result === 'string') {
      showSnackbar({ message: SETTLE_ERROR_TEXT[result] });
      return;
    }
    setRepaying(null);
    showSnackbar({
      message: share.direction === 'lent' ? 'Repayment recorded' : 'Marked paid',
      actionLabel: 'Undo',
      onAction: () => {
        undoSettle(result).catch(() => undefined);
      },
    });
  }

  function confirmDelete(share: IouShare) {
    showDialog({
      title: 'Delete this IOU?',
      message: 'It is removed from your ledger. Your transactions are not changed. You can undo this.',
      icon: 'account-remove-outline',
      actions: [
        { label: 'Cancel', variant: 'ghost' },
        {
          label: 'Delete',
          variant: 'primary',
          onPress: async () => {
            await remove(share);
            showSnackbar({
              message: 'IOU deleted',
              actionLabel: 'Undo',
              onAction: () => {
                restore(share).catch(() => undefined);
              },
            });
          },
        },
      ],
    });
  }

  function shareTitle(share: IouShare): string {
    const source = share.sourceTransactionId
      ? transactions.find(t => t.id === share.sourceTransactionId)
      : undefined;
    if (share.note) return redactText(share.note);
    if (source) return `Split · ${redactText(source.merchantName)}`;
    return share.direction === 'lent' ? 'You lent' : 'You borrowed';
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <HeaderBackButton onPress={() => navigation.goBack()} />
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {openShares.length} open{person ? ` · since ${fmtMonthYear(person.createdAt)}` : ''}
          </Text>
        </View>
        <HeaderSpacer />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Contact + net card */}
        <View style={styles.card}>
          <View style={styles.contactRow}>
            <View style={[styles.avatar, { backgroundColor: avatarColorFor(displayName).bg }]}>
              <Text style={[styles.avatarText, { color: avatarColorFor(displayName).fg }]}>
                {initialsOf(displayName)}
              </Text>
            </View>
            <View style={styles.contactText}>
              <Text style={styles.contactName} numberOfLines={1}>
                {displayName}
              </Text>
              <View style={[styles.tag, owedPositive ? styles.getBadge : styles.oweBadge]}>
                <View style={[styles.dot, owedPositive ? styles.getDot : styles.oweDot]} />
                <Text style={[styles.tagText, owedPositive ? styles.getText : styles.oweText]}>{tag}</Text>
              </View>
            </View>
          </View>

          {/* Net banner */}
          <View style={styles.banner}>
            <View style={styles.bannerTop}>
              <View style={styles.bannerLabelRow}>
                <Icon
                  name={owedPositive ? 'arrow-bottom-left' : 'arrow-top-right'}
                  size={16}
                  color={owedPositive ? c.approvedFg : c.failedFg}
                />
                <Text style={styles.bannerLabel}>TOTAL NET OUTSTANDING</Text>
              </View>
            </View>
            <Text style={[styles.bannerValue, owedPositive ? styles.getText : styles.oweText]} testID="person-net">
              {net === 0 ? formatRupeesFromMinor(0) : `${owedPositive ? '+' : '-'}${formatRupeesFromMinor(Math.abs(net))}`}
            </Text>
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Text style={styles.metricLabel}>Lent</Text>
                <Text style={styles.metricValue} numberOfLines={1}>
                  {formatRupeesFromMinor(metrics.lent)}
                </Text>
              </View>
              <View style={styles.metric}>
                <Text style={styles.metricLabel}>Borrowed</Text>
                <Text style={styles.metricValue} numberOfLines={1}>
                  {formatRupeesFromMinor(metrics.borrowed)}
                </Text>
              </View>
              <View style={styles.metric}>
                <Text style={styles.metricLabel}>Last settled</Text>
                <Text style={styles.metricValue} numberOfLines={1}>
                  {metrics.lastSettledAt ? fmtDay(metrics.lastSettledAt) : '—'}
                </Text>
              </View>
            </View>
          </View>

          <Button
            label="Add split"
            variant="brand"
            onPress={() => setAdding(true)}
            icon={<Icon name="plus" size={18} color={c.onObsidian} />}
            testID="person-add-split"
          />
        </View>

        {/* Active splits */}
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Active splits & IOUs</Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{openShares.length}</Text>
            </View>
          </View>
          {openShares.length === 0 ? (
            <Text style={styles.empty}>Nothing open here.</Text>
          ) : (
            openShares.map(share => (
              <View key={share.id} style={styles.shareCard} testID="person-share">
                <View style={styles.shareTop}>
                  <View style={styles.shareIcon}>
                    <Icon
                      name={share.sourceTransactionId ? 'receipt' : 'cash'}
                      size={22}
                      color={c.primary}
                    />
                  </View>
                  <View style={styles.shareMeta}>
                    <Text style={styles.shareTitle} numberOfLines={1}>
                      {shareTitle(share)}
                    </Text>
                    <Text style={styles.shareSub} numberOfLines={1}>
                      {fmtDay(share.createdAt)} · {share.sourceTransactionId ? 'From a split' : 'Manual entry'}
                    </Text>
                    {dueLabel(share.dueAt, now) ? (
                      <View
                        style={[
                          styles.dueBadge,
                          (daysUntilDue(share.dueAt, now) ?? 0) < 0 ? styles.dueOverdue : styles.dueSoon,
                        ]}>
                        <Text
                          style={[
                            styles.dueBadgeText,
                            { color: (daysUntilDue(share.dueAt, now) ?? 0) < 0 ? c.failedFg : c.pendingFg },
                          ]}>
                          {dueLabel(share.dueAt, now)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.shareAmountCol}>
                    <Text style={[styles.shareAmount, share.direction === 'lent' ? styles.getText : styles.oweText]}>
                      {share.direction === 'lent' ? '+' : '-'}
                      {formatRupeesFromMinor(share.amountMinor)}
                    </Text>
                    <Text style={[styles.shareDir, share.direction === 'lent' ? styles.getText : styles.oweText]}>
                      {share.direction === 'lent' ? 'owes you' : 'you owe'}
                    </Text>
                  </View>
                </View>
                <View style={styles.shareActions}>
                  <Pressable
                    onPress={() => setEditing(share)}
                    style={styles.editAction}
                    accessibilityRole="button"
                    accessibilityLabel="Edit IOU"
                    testID="person-edit">
                    <Icon name="pencil-outline" size={22} color={c.primary} />
                  </Pressable>
                  <Pressable
                    onPress={() => confirmDelete(share)}
                    style={styles.editAction}
                    accessibilityRole="button"
                    accessibilityLabel="Delete IOU"
                    testID="person-delete">
                    <Icon name="delete-outline" size={22} color={c.failedFg} />
                  </Pressable>
                  <Button
                    label={share.direction === 'lent' ? 'Record repayment' : 'Mark paid'}
                    variant="brand"
                    onPress={() => setRepaying(share)}
                    style={styles.shareAction}
                    testID="person-settle"
                  />
                </View>
              </View>
            ))
          )}
        </View>

        {/* Settlement history */}
        {shownSettled.length > 0 || hiddenCount > 0 || showSettled ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Settlement history</Text>
              {hiddenCount > 0 || showSettled ? (
                <Pressable onPress={() => setShowSettled(v => !v)} testID="person-show-settled" hitSlop={8}>
                  <Text style={styles.link}>{showSettled ? 'Show less' : `Show all (${hiddenCount})`}</Text>
                </Pressable>
              ) : null}
            </View>
            {shownSettled.length === 0 ? (
              <Text style={styles.empty}>No settlements yet.</Text>
            ) : (
              shownSettled.map(share => (
                <View key={share.id} style={styles.historyRow} testID="person-settled">
                  <View style={styles.historyIcon}>
                    <Icon name="check" size={18} color={c.approvedFg} />
                  </View>
                  <View style={styles.shareMeta}>
                    <Text style={styles.historyTitle} numberOfLines={1}>
                      {shareTitle(share)}
                    </Text>
                    <Text style={styles.shareSub} numberOfLines={1}>
                      Settled {share.settledAt ? fmtDay(share.settledAt) : ''}
                    </Text>
                  </View>
                  <View style={styles.shareAmountCol}>
                    <Text style={styles.historyAmount}>{formatRupeesFromMinor(share.amountMinor)}</Text>
                    <Text style={styles.shareSub}>Cleared</Text>
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>

      <RepaymentSheet visible={repaying != null} onClose={() => setRepaying(null)} share={repaying} onSettle={onSettle} />
      <EditIouSheet share={editing} onClose={() => setEditing(null)} />
      <ManualIouSheet
        visible={adding}
        onClose={() => setAdding(false)}
        initialPersonName={person?.name ?? ''}
      />
    </SafeAreaView>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
    headerCenter: { flex: 1, alignItems: 'center' },
    headerTitle: { ...typography.headlineSm, color: c.onSurface },
    headerSubtitle: { ...typography.labelMd, fontWeight: '600', color: c.outline, marginTop: 1 },
    content: { padding: spacing.screen, gap: spacing.md, paddingBottom: spacing.xl * 2 },

    card: {
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radii.md,
      padding: spacing.md,
      gap: spacing.md,
    },
    contactRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    avatar: { width: 56, height: 56, borderRadius: radii.default, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    avatarText: { ...typography.headlineSm },
    contactText: { flex: 1, minWidth: 0, gap: spacing.xs },
    contactName: { ...typography.headlineMd, color: c.onSurface },

    tag: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.full },
    tagText: { ...typography.labelSm },
    getBadge: { backgroundColor: c.approvedBg },
    oweBadge: { backgroundColor: c.failedBg },
    dot: { width: 8, height: 8, borderRadius: radii.full },
    getDot: { backgroundColor: c.approvedFg },
    oweDot: { backgroundColor: c.failedFg },

    banner: { backgroundColor: c.surfaceContainerLow, borderRadius: radii.default, padding: spacing.md, gap: spacing.sm },
    bannerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    bannerLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    bannerLabel: { ...typography.labelSm, color: c.outline, letterSpacing: 0.6 },
    bannerValue: { ...typography.displayHero, fontSize: 34, lineHeight: 40 },
    metrics: { flexDirection: 'row', gap: spacing.sm, backgroundColor: c.surfaceContainerLowest, borderRadius: radii.sm, padding: spacing.sm, marginTop: spacing.xs },
    metric: { flex: 1, minWidth: 0 },
    metricLabel: { ...typography.labelSm, color: c.outline },
    metricValue: { ...typography.labelLg, color: c.onSurface, marginTop: 2 },

    getText: { color: c.approvedFg },
    oweText: { color: c.failedFg },

    section: { gap: spacing.sm },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs },
    sectionTitle: { ...typography.headlineSm, color: c.onSurface },
    countPill: { minWidth: 20, height: 20, borderRadius: radii.full, paddingHorizontal: spacing.xs, backgroundColor: c.approvedBg, alignItems: 'center', justifyContent: 'center' },
    countPillText: { ...typography.labelSm, color: c.approvedFg },
    link: { ...typography.labelMd, color: c.primary },
    empty: { ...typography.bodyMd, color: c.outline, paddingHorizontal: spacing.xs },

    shareCard: {
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radii.md,
      padding: spacing.md,
      gap: spacing.md,
    },
    shareTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    shareIcon: { width: 48, height: 48, borderRadius: radii.default, backgroundColor: c.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    shareMeta: { flex: 1, minWidth: 0 },
    shareTitle: { ...typography.headlineSm, color: c.onSurface },
    shareSub: { ...typography.labelMd, fontWeight: '500', color: c.outline, marginTop: 2 },
    dueBadge: { alignSelf: 'flex-start', paddingHorizontal: spacing.xs, paddingVertical: 1, borderRadius: radii.full, marginTop: spacing.xs },
    dueSoon: { backgroundColor: c.pendingBg },
    dueOverdue: { backgroundColor: c.failedBg },
    dueBadgeText: { ...typography.labelSm },
    shareAmountCol: { alignItems: 'flex-end', flexShrink: 0 },
    shareAmount: { ...typography.headlineMd },
    shareDir: { ...typography.labelSm, marginTop: 2 },
    shareActions: { flexDirection: 'row', gap: spacing.sm, borderTopColor: c.outlineVariant, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md },
    shareAction: { flex: 1, minHeight: 56 },
    // Edit + Delete are compact icon buttons (48 wide, 56 tall like the settle
    // button) so "Record repayment" keeps one line on a narrow phone.
    editAction: {
      width: 48,
      minHeight: 56,
      borderRadius: radii.full,
      backgroundColor: c.surfaceContainerHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },

    historyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radii.default,
      padding: spacing.md,
    },
    historyIcon: { width: 40, height: 40, borderRadius: radii.full, backgroundColor: c.approvedBg, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    historyTitle: { ...typography.bodyLg, fontWeight: '700', color: c.onSurface },
    historyAmount: { ...typography.headlineSm, color: c.onSurface },
  });
