import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View, ViewStyle, StyleProp } from 'react-native';
import { Icon } from '../icons';
import { spacing, typography, useColors, ColorTokens } from '../../theme';

/**
 * Dense grouped-settings primitives (Stitch "Vibrant Pulse" redesign).
 *
 * A section = one `SettingsCard` holding several `SettingsRow`s separated by
 * inset `RowDivider`s — never one floating card per row. `SectionHeader` sits
 * above each card. Shared by SettingsScreen and the Profile sheet so both read
 * as the same system.
 */

const ICON_SIZE = 36;
const ROW_GAP = 12;
const DIVIDER_INSET = spacing.md + ICON_SIZE + ROW_GAP; // aligns under the title

export function SectionHeader({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={[styles.headerWrap, style]}>
      <Text style={styles.headerText}>{label}</Text>
    </View>
  );
}

export function SettingsCard({
  children,
  style,
  testID,
  dividers,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Interleave a RowDivider between each truthy child (nulls/false filtered). */
  dividers?: boolean;
}) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  let content: React.ReactNode = children;
  if (dividers) {
    const items = React.Children.toArray(children).filter(Boolean);
    content = items.map((child, i) => (
      <React.Fragment key={i}>
        {i > 0 ? <RowDivider /> : null}
        {child}
      </React.Fragment>
    ));
  }
  return (
    <View style={[styles.card, style]} testID={testID}>
      {content}
    </View>
  );
}

export function RowDivider() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return <View style={styles.divider} />;
}

export interface SettingsRowProps {
  icon?: string;
  title: string;
  caption?: string;
  /** Right-aligned slot: a Switch, chevron, badge, value text, etc. */
  right?: React.ReactNode;
  /** Shows a chevron on the right when no custom `right` is given. */
  chevron?: boolean;
  onPress?: () => void;
  testID?: string;
  disabled?: boolean;
  /** Red title/icon for destructive rows (e.g. Restore). */
  destructive?: boolean;
  /** Dim the whole row (e.g. an empty "none right now" state). */
  muted?: boolean;
}

export function SettingsRow({
  icon,
  title,
  caption,
  right,
  chevron,
  onPress,
  testID,
  disabled,
  destructive,
  muted,
}: SettingsRowProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const titleColor = destructive ? c.error : c.onSurface;
  const iconColor = destructive ? c.error : c.onSurfaceVariant;

  const body = (
    <>
      {icon ? (
        <View style={styles.iconChip}>
          <Icon name={icon} size={20} color={iconColor} />
        </View>
      ) : null}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: titleColor }]} numberOfLines={2}>
          {title}
        </Text>
        {caption ? (
          <Text style={styles.rowCaption} numberOfLines={2}>
            {caption}
          </Text>
        ) : null}
      </View>
      {right ?? (chevron ? <Icon name="chevron-right" size={22} color={c.outline} /> : null)}
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.row, muted && styles.rowMuted]} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      testID={testID}
      style={({ pressed }) => [styles.row, muted && styles.rowMuted, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

export function Badge({ label, tone = 'warning', testID }: { label: string; tone?: 'warning' | 'neutral'; testID?: string }) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const isWarn = tone === 'warning';
  return (
    <View style={[styles.badge, isWarn ? styles.badgeWarn : styles.badgeNeutral]} testID={testID}>
      <Text style={[styles.badgeText, { color: isWarn ? c.tertiary : c.onSurfaceVariant }]}>{label}</Text>
    </View>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    headerWrap: {
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
      marginLeft: spacing.xs,
    },
    headerText: {
      ...typography.labelMd,
      color: c.outline,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
    },
    card: {
      backgroundColor: c.surfaceContainerLow,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.outlineVariant,
      overflow: 'hidden',
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: c.outlineVariant,
      marginLeft: DIVIDER_INSET,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: ROW_GAP,
      minHeight: 56,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
    },
    rowMuted: { opacity: 0.55 },
    pressed: { backgroundColor: c.surfaceContainer },
    iconChip: {
      width: ICON_SIZE,
      height: ICON_SIZE,
      borderRadius: ICON_SIZE / 2,
      backgroundColor: c.surfaceContainerLowest,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: { flex: 1 },
    rowTitle: { ...typography.labelLg },
    rowCaption: { ...typography.bodyMd, color: c.onSurfaceVariant, marginTop: 1 },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: 9999,
    },
    badgeWarn: { backgroundColor: 'rgba(254, 165, 31, 0.20)' },
    badgeNeutral: { backgroundColor: c.surfaceContainerHigh },
    badgeText: { ...typography.labelMd },
  });
