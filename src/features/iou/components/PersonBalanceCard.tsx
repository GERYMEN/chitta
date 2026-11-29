import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../../shared/icons';
import { avatarColorFor, radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { REDACTED_TEXT } from '../../../shared/privacy/redaction';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';

export interface PersonBalanceCardProps {
  /** Already redaction-masked display name. */
  displayName: string;
  /** Person net in minor units: > 0 owed to you, < 0 you owe. */
  netMinor: number;
  subtitle: string;
  /** Soonest due among open shares, e.g. "Due in 5d" / "Overdue 2d". */
  dueBadge?: { label: string; overdue: boolean } | null;
  onPress: () => void;
  testID?: string;
}

/** Initials from the (already redacted) name; masked names stay masked. */
export function initialsOf(name: string): string {
  if (name === REDACTED_TEXT) return '••';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

/**
 * People & IOUs list card (DESIGN.md "Vibrant Pulse"): avatar monogram tinted
 * by direction, name + subtitle, signed amount. Whole card opens the person's
 * shares, where settle / delete live.
 */
export function PersonBalanceCard({
  displayName,
  netMinor,
  subtitle,
  dueBadge,
  onPress,
  testID,
}: PersonBalanceCardProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const owed = netMinor > 0;
  const owe = netMinor < 0;
  const ink = avatarColorFor(displayName);
  const amount = owed
    ? `+${formatRupeesFromMinor(netMinor)}`
    : owe
      ? `-${formatRupeesFromMinor(-netMinor)}`
      : formatRupeesFromMinor(0);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={[styles.avatar, { backgroundColor: ink.bg }]}>
        <Text style={[styles.avatarText, { color: ink.fg }]}>{initialsOf(displayName)}</Text>
      </View>
      <View style={styles.middle}>
        <Text style={styles.name} numberOfLines={1}>
          {displayName}
        </Text>
        <View style={styles.subRow}>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
          {dueBadge ? (
            <View style={[styles.dueBadge, dueBadge.overdue ? styles.dueOverdue : styles.dueSoon]}>
              <Text style={[styles.dueBadgeText, dueBadge.overdue ? styles.oweText : styles.pendingText]}>
                {dueBadge.label}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, owed ? styles.amountOwed : owe ? styles.amountOwe : null]}>
          {amount}
        </Text>
        <Icon name="chevron-right" size={20} color={c.outline} />
      </View>
    </Pressable>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: c.surfaceContainerLowest,
      borderColor: c.outlineVariant,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radii.md,
      padding: spacing.md,
      minHeight: 64,
    },
    pressed: { opacity: 0.6 },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: radii.default,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    avatarText: { ...typography.labelLg },
    middle: { flex: 1, minWidth: 0 },
    name: { ...typography.bodyLg, fontWeight: '700', color: c.onSurface },
    subRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 },
    subtitle: { ...typography.labelMd, fontWeight: '500', color: c.outline, flexShrink: 1 },
    dueBadge: { paddingHorizontal: spacing.xs, paddingVertical: 1, borderRadius: radii.full, flexShrink: 0 },
    dueSoon: { backgroundColor: c.pendingBg },
    dueOverdue: { backgroundColor: c.failedBg },
    dueBadgeText: { ...typography.labelSm },
    pendingText: { color: c.pendingFg },
    oweText: { color: c.failedFg },
    right: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
    amount: { ...typography.headlineSm, color: c.onSurface },
    amountOwed: { color: c.approvedFg },
    amountOwe: { color: c.failedFg },
  });
