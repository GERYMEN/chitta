import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { HeaderBackButton, HeaderSpacer } from '../../../shared/ui/HeaderBackButton';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { RootStackParamList } from '../../../app/navigation/routes';
import { redactText, useRedacted } from '../../../shared/privacy/redaction';
import { useNow } from '../../../shared/hooks/useNow';
import { activeShares, daysUntilDue, dueLabel, isSettled, personNet, totals } from '../../../domain/iou/iou.rules';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { useIouStore } from '../state/iouStore';
import { ManualIouSheet } from '../components/ManualIouSheet';
import { PersonBalanceCard } from '../components/PersonBalanceCard';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Filter = 'all' | 'owed' | 'owe';

interface PersonRow {
  id: string;
  name: string;
  net: number;
  openCount: number;
  dueBadge: { label: string; overdue: boolean } | null;
}

function openCountLabel(n: number): string {
  if (n <= 0) return 'Settled up';
  return `${n} open ${n === 1 ? 'IOU' : 'IOUs'}`;
}

/**
 * R10 (D-f): People & IOUs. One card per person who has an active share
 * (unsettled, or settled within 30 days), grouped into "you are owed" and
 * "you owe", with a net hero, you-get/you-owe summary, search and filter pills.
 * Tap a card -> that person's shares (settle / delete live there). Names are the
 * user's own free text and are masked in Private mode.
 */
export function PeopleScreen() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const navigation = useNavigation<Nav>();
  useRedacted();
  const people = useIouStore(state => state.people);
  const shares = useIouStore(state => state.shares);
  const refresh = useIouStore(state => state.refresh);
  const now = useNow(shares.length);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
    }, [refresh]),
  );

  const rows = useMemo<PersonRow[]>(() => {
    const active = activeShares(shares, now);
    return people
      .filter(person => active.some(s => s.personId === person.id))
      .map(person => {
        const mine = shares.filter(s => s.personId === person.id);
        const open = mine.filter(s => !isSettled(s));
        // Soonest due among open shares: overdue (most negative) first.
        let soonest: number | null = null;
        let soonestAt: string | null = null;
        for (const s of open) {
          const d = daysUntilDue(s.dueAt, now);
          if (d != null && (soonest == null || d < soonest)) {
            soonest = d;
            soonestAt = s.dueAt;
          }
        }
        const label = dueLabel(soonestAt, now);
        return {
          id: person.id,
          name: person.name,
          net: personNet(mine),
          openCount: active.filter(s => s.personId === person.id).length,
          dueBadge: label ? { label, overdue: (soonest ?? 0) < 0 } : null,
        };
      });
  }, [people, shares, now]);

  const sums = useMemo(() => totals(shares), [shares]);
  const netMinor = sums.youGetMinor - sums.youOweMinor;
  const owedRows = useMemo(() => rows.filter(r => r.net > 0), [rows]);
  const oweRows = useMemo(() => rows.filter(r => r.net < 0), [rows]);

  const match = useCallback(
    (r: PersonRow) => {
      const q = query.trim().toLowerCase();
      return q === '' || r.name.toLowerCase().includes(q);
    },
    [query],
  );
  const showOwed = filter !== 'owe';
  const showOwe = filter !== 'owed';
  const visibleOwed = useMemo(() => owedRows.filter(match), [owedRows, match]);
  const visibleOwe = useMemo(() => oweRows.filter(match), [oweRows, match]);
  const nothing = (!showOwed || visibleOwed.length === 0) && (!showOwe || visibleOwe.length === 0);

  const owedPositive = netMinor >= 0;

  function openPerson(id: string) {
    navigation.navigate('PersonIous', { personId: id });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <HeaderBackButton onPress={() => navigation.goBack()} />
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>People & IOUs</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {rows.length} active · {owedPositive ? '+' : '-'}
            {formatRupeesFromMinor(Math.abs(netMinor))} net
          </Text>
        </View>
        <HeaderSpacer />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Net balance hero */}
        <View style={styles.hero} testID="people-net-hero">
          <View style={styles.heroTop}>
            <View style={styles.heroLeft}>
              <Text style={styles.heroLabel}>NET BALANCE POSITION</Text>
              <Text style={[styles.heroValue, owedPositive ? styles.getText : styles.oweText]}>
                {owedPositive ? '+' : '-'}
                {formatRupeesFromMinor(Math.abs(netMinor))}
              </Text>
            </View>
            <View style={[styles.heroBadge, owedPositive ? styles.getBadge : styles.oweBadge]}>
              <View style={[styles.dot, owedPositive ? styles.getDot : styles.oweDot]} />
              <Text style={[styles.heroBadgeText, owedPositive ? styles.getText : styles.oweText]}>
                {netMinor === 0 ? 'Settled up' : owedPositive ? 'Owed to you' : 'You owe'}
              </Text>
            </View>
          </View>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryCard, styles.getCard]}>
              <View style={styles.summaryHead}>
                <Icon name="arrow-down" size={16} color={c.approvedFg} />
                <Text style={[styles.summaryKicker, styles.getText]}>YOU GET</Text>
              </View>
              <Text style={styles.summaryValue} numberOfLines={1}>
                {formatRupeesFromMinor(sums.youGetMinor)}
              </Text>
              <Text style={styles.summaryMeta} numberOfLines={1}>
                from {owedRows.length} {owedRows.length === 1 ? 'friend' : 'friends'}
              </Text>
            </View>
            <View style={[styles.summaryCard, styles.oweCard]}>
              <View style={styles.summaryHead}>
                <Icon name="arrow-up" size={16} color={c.failedFg} />
                <Text style={[styles.summaryKicker, styles.oweText]}>YOU OWE</Text>
              </View>
              <Text style={styles.summaryValue} numberOfLines={1}>
                {formatRupeesFromMinor(sums.youOweMinor)}
              </Text>
              <Text style={styles.summaryMeta} numberOfLines={1}>
                to {oweRows.length} {oweRows.length === 1 ? 'person' : 'people'}
              </Text>
            </View>
          </View>
        </View>

        <Button
          label="Add an IOU"
          variant="brand"
          onPress={() => setAdding(true)}
          icon={<Icon name="plus" size={18} color={c.onObsidian} />}
          testID="people-add"
        />

        {/* Search */}
        <View style={styles.searchBox}>
          <Icon name="magnify" size={20} color={c.outline} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search a person..."
            placeholderTextColor={c.outline}
            autoCapitalize="none"
            autoCorrect={false}
            testID="people-search"
          />
          {query !== '' ? (
            <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear search" hitSlop={8}>
              <Icon name="close" size={18} color={c.outline} />
            </Pressable>
          ) : null}
        </View>

        {/* Filter pills */}
        <View style={styles.pills}>
          <FilterPill label={`All (${rows.length})`} active={filter === 'all'} onPress={() => setFilter('all')} styles={styles} />
          <FilterPill
            label={`You get (${owedRows.length})`}
            active={filter === 'owed'}
            onPress={() => setFilter('owed')}
            styles={styles}
          />
          <FilterPill
            label={`You owe (${oweRows.length})`}
            active={filter === 'owe'}
            onPress={() => setFilter('owe')}
            styles={styles}
          />
        </View>

        {nothing ? (
          <View style={styles.empty} testID="people-empty">
            <View style={styles.emptyIcon}>
              <Icon name="check" size={26} color={c.approvedFg} />
            </View>
            <Text style={styles.emptyTitle}>
              {rows.length === 0 ? 'No IOUs yet' : 'All caught up!'}
            </Text>
            <Text style={styles.emptyBody}>
              {rows.length === 0
                ? 'Split an expense from its detail, or add one here.'
                : 'No matching balances found.'}
            </Text>
          </View>
        ) : null}

        {showOwed && visibleOwed.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>YOU ARE OWED ({visibleOwed.length})</Text>
              <Text style={[styles.sectionTotal, styles.getText]}>
                {formatRupeesFromMinor(sums.youGetMinor)} total
              </Text>
            </View>
            {visibleOwed.map(r => (
              <PersonBalanceCard
                key={r.id}
                displayName={redactText(r.name)}
                netMinor={r.net}
                subtitle={openCountLabel(r.openCount)}
                dueBadge={r.dueBadge}
                onPress={() => openPerson(r.id)}
                testID="people-row"
              />
            ))}
          </View>
        ) : null}

        {showOwe && visibleOwe.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>YOU OWE ({visibleOwe.length})</Text>
              <Text style={[styles.sectionTotal, styles.oweText]}>
                {formatRupeesFromMinor(sums.youOweMinor)} total
              </Text>
            </View>
            {visibleOwe.map(r => (
              <PersonBalanceCard
                key={r.id}
                displayName={redactText(r.name)}
                netMinor={r.net}
                subtitle={openCountLabel(r.openCount)}
                dueBadge={r.dueBadge}
                onPress={() => openPerson(r.id)}
                testID="people-row"
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
      <ManualIouSheet visible={adding} onClose={() => setAdding(false)} />
    </SafeAreaView>
  );
}

function FilterPill({
  label,
  active,
  onPress,
  styles,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.pill, active && styles.pillActive]}>
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </Pressable>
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

    hero: {
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radii.md,
      padding: spacing.md,
      gap: spacing.md,
    },
    heroTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    heroLeft: { flex: 1, minWidth: 0 },
    heroLabel: { ...typography.labelSm, color: c.outline, letterSpacing: 0.6 },
    heroValue: { ...typography.displayHero, fontSize: 34, lineHeight: 40, marginTop: 2 },
    heroBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radii.full,
      flexShrink: 0,
    },
    heroBadgeText: { ...typography.labelSm },
    getBadge: { backgroundColor: c.approvedBg },
    oweBadge: { backgroundColor: c.failedBg },
    dot: { width: 8, height: 8, borderRadius: radii.full },
    getDot: { backgroundColor: c.approvedFg },
    oweDot: { backgroundColor: c.failedFg },

    summaryRow: { flexDirection: 'row', gap: spacing.sm },
    summaryCard: { flex: 1, minWidth: 0, borderRadius: radii.default, padding: spacing.sm, gap: spacing.xs, borderWidth: StyleSheet.hairlineWidth },
    getCard: { backgroundColor: c.approvedBg, borderColor: c.approvedBg },
    oweCard: { backgroundColor: c.failedBg, borderColor: c.failedBg },
    summaryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    summaryKicker: { ...typography.labelSm },
    summaryValue: { ...typography.headlineSm, color: c.onSurface },
    summaryMeta: { ...typography.labelMd, fontWeight: '500', color: c.outline },

    getText: { color: c.approvedFg },
    oweText: { color: c.failedFg },

    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: 48,
      paddingHorizontal: spacing.md,
      borderRadius: radii.full,
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
    },
    searchInput: { flex: 1, ...typography.bodyMd, color: c.onSurface, padding: 0 },

    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    pill: {
      height: 36,
      paddingHorizontal: spacing.md,
      borderRadius: radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
    },
    pillActive: { backgroundColor: c.obsidian, borderColor: c.obsidian },
    pillText: { ...typography.labelMd, color: c.outline },
    pillTextActive: { color: c.onObsidian },

    section: { gap: spacing.sm },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs },
    sectionTitle: { ...typography.labelSm, color: c.outline, letterSpacing: 0.6 },
    sectionTotal: { ...typography.labelMd },

    empty: {
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radii.md,
      padding: spacing.xl,
    },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: radii.default,
      backgroundColor: c.approvedBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs,
    },
    emptyTitle: { ...typography.bodyLg, fontWeight: '700', color: c.onSurface },
    emptyBody: { ...typography.bodyMd, color: c.outline, textAlign: 'center' },
  });
