import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chip } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { spacing, typography, useColors, ColorTokens } from '../../../theme';
import { formatRupeesFromMinor } from '../../../shared/utils/currency';
import { scanProgressLabel } from '../../../domain/settings/smsSyncStart.rules';
import { TourTarget } from '../../tour/components/TourTarget';

/** R4b: a running SMS scan (counts only). */
export interface SyncProgressView {
  scanned: number;
  total: number;
  cancelling: boolean;
}

export interface BalanceCardProps {
  totalBalanceMinor: number;
  onAddRecord: () => void;
  onSyncSms: () => void;
  /** R4b: while set, the action row shows the scan progress + Cancel. */
  syncProgress?: SyncProgressView | null;
  onCancelSync?: () => void;
}

export function BalanceCard({
  totalBalanceMinor,
  onAddRecord,
  onSyncSms,
  syncProgress = null,
  onCancelSync,
}: BalanceCardProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <Card tone="obsidian" style={styles.card}>
      <View style={styles.topRow}>
        <Text style={styles.label}>TOTAL BALANCE</Text>
        <Chip
          label="Verified & Approved"
          tone="active"
          icon={<Icon name="check-decagram" size={14} color={c.primaryContainer} />}
        />
      </View>

      <Text style={styles.amount}>{formatRupeesFromMinor(totalBalanceMinor, { showPaise: true })}</Text>

      {/* R4b: progress replaces the buttons in the same 48dp row — no layout jump. */}
      {syncProgress ? (
        <View style={styles.actions} testID="sync-progress">
          <View style={styles.progressTextWrap} accessibilityLiveRegion="polite">
            <Text style={styles.progressText} numberOfLines={1}>
              {scanProgressLabel(syncProgress.scanned, syncProgress.total, syncProgress.cancelling)}
            </Text>
          </View>
          <Button
            label="Cancel"
            variant="ghost"
            onPress={onCancelSync}
            disabled={syncProgress.cancelling}
            fullWidth={false}
            style={styles.cancelButton}
            testID="sync-cancel"
          />
        </View>
      ) : (
        <View style={styles.actions}>
          <Button label="Add Record" variant="brand" onPress={onAddRecord} fullWidth={false} style={styles.actionButton} />
          {/* R4c: tour step 1 spotlights Sync SMS. */}
          <TourTarget targetKey="home.sync" style={styles.actionSlot}>
            <Button label="Sync SMS" variant="ghost" onPress={onSyncSms} fullWidth={false} style={styles.actionFill} />
          </TourTarget>
        </View>
      )}
    </Card>
  );
}

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    ...typography.labelMd,
    color: c.inverseOnSurface,
    letterSpacing: 0.5,
  },
  amount: {
    ...typography.displayHeroMobile,
    color: c.onObsidian,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  // Both home actions are 48dp tall. minHeight overrides the brand variant's
  // 56dp floor so Add Record matches the ghost Sync SMS button exactly.
  actionButton: {
    flex: 1,
    height: 48,
    minHeight: 48,
  },
  actionSlot: {
    flex: 1,
  },
  actionFill: {
    height: 48,
    minHeight: 48,
  },
  progressTextWrap: {
    flex: 2,
    height: 48,
    justifyContent: 'center',
  },
  progressText: {
    ...typography.labelLg,
    color: c.onObsidian,
  },
  cancelButton: {
    flex: 1,
    height: 48,
  },
});
