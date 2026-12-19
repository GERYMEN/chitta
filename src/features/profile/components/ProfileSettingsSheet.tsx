import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { BottomSheet, SectionHeader, SettingsCard, SettingsRow, RowDivider, Badge } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { spacing, typography, useColors, ColorTokens } from '../../../theme';
import { RootStackParamList } from '../../../app/navigation/routes';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { useSmsReaderStore, visibleUnparsed } from '../../sms-sync/smsReaderStore';
import { ProfileForm } from './ProfileForm';
import { ProfileFormValues } from './profileForm.schema';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export interface ProfileSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
  /** R4c: replay the first-run tour (spotlights Home). */
  onReplayTour?: () => void;
}

/**
 * Home → tap the avatar / name → profile. Name + approval mode + threshold,
 * and the day-to-day review tools (People, Categories, Bills, Budgets, messages
 * not understood). App config lives on the Settings screen (the gear).
 */
export function ProfileSettingsSheet({ visible, onClose, onReplayTour }: ProfileSettingsSheetProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const navigation = useNavigation<Nav>();

  const unparsedRows = useSmsReaderStore(state => state.unparsed);
  const allTransactions = useTransactionsStore(state => state.transactions);
  const notUnderstoodCount = visibleUnparsed(unparsedRows, allTransactions).length;

  const { userName, approvalMode, autoApproveThreshold } = useTransactionsStore(
    useShallow(state => ({
      userName: state.userName,
      approvalMode: state.approvalMode,
      autoApproveThreshold: state.autoApproveThreshold,
    })),
  );
  const [saving, setSaving] = useState(false);

  function go<T extends keyof RootStackParamList>(screen: T) {
    onClose();
    navigation.navigate(screen as never);
  }

  async function handleSubmit(values: ProfileFormValues) {
    setSaving(true);
    try {
      await useTransactionsStore.getState().updateProfile(values);
      ToastAndroid.show('Settings saved', ToastAndroid.SHORT);
      onClose();
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    } finally {
      setSaving(false);
    }
  }

  const hasNotUnderstood = notUnderstoodCount > 0;

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Profile & approvals</Text>
          <Text style={styles.subtitle}>Control SMS sync rules and app configuration</Text>
        </View>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          testID="profile-sheet-close"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <Icon name="close" size={22} color={c.onSurfaceVariant} />
        </Pressable>
      </View>

      {/* YOU & APPROVALS */}
      <SectionHeader label="You & Approvals" style={styles.firstHeader} />
      <SettingsCard style={styles.formCard}>
        <ProfileForm
          initialValues={{ userName, approvalMode, autoApproveThreshold }}
          onSubmit={handleSubmit}
          submitLabel="Save changes"
          submitting={saving}
        />
      </SettingsCard>

      {/* MANAGE */}
      <SectionHeader label="Manage" />
      <SettingsCard>
        {hasNotUnderstood ? (
          <>
            <SettingsRow
              icon="message-question-outline"
              title="Messages not understood"
              caption={`${notUnderstoodCount} pending classification review`}
              testID="settings-not-understood-row"
              onPress={() => go('NotUnderstood')}
              right={<Badge label={`${notUnderstoodCount} to review`} tone="warning" testID="not-understood-badge" />}
            />
            <RowDivider />
          </>
        ) : null}
        <SettingsRow icon="account-cash-outline" title="People & IOUs" caption="Who owes you, and who you owe" testID="settings-people-row" onPress={() => go('People')} chevron />
        <RowDivider />
        <SettingsRow icon="shape-outline" title="Categories" caption="Custom categories and merchant rules" testID="settings-categories-row" onPress={() => go('Categories')} chevron />
        <RowDivider />
        <SettingsRow icon="file-document-outline" title="Bills & dues" caption="Card statements, bills and reminders" testID="settings-bills-row" onPress={() => go('Bills')} chevron />
        <RowDivider />
        <SettingsRow icon="gauge" title="Budgets" caption="Monthly spending caps, overall and by category" testID="settings-budgets-row" onPress={() => go('Budgets')} chevron />
        {!hasNotUnderstood ? (
          <>
            <RowDivider />
            <SettingsRow
              icon="message-question-outline"
              title="Messages not understood"
              caption="None right now"
              testID="settings-not-understood-row"
              onPress={() => go('NotUnderstood')}
              muted
              chevron
            />
          </>
        ) : null}
      </SettingsCard>

      {onReplayTour ? (
        <>
          <SectionHeader label="Help" />
          <SettingsCard>
            <SettingsRow icon="map-marker-path" title="Replay tour" caption="Show the quick app tour again" testID="settings-replay-tour-row" onPress={onReplayTour} chevron />
          </SettingsCard>
        </>
      ) : null}
    </BottomSheet>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    headerText: { flex: 1 },
    title: { ...typography.headlineMd, color: c.onSurface },
    subtitle: { ...typography.bodyMd, color: c.onSurfaceVariant, marginTop: 2 },
    closeBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: c.surfaceContainerHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: { opacity: 0.6 },
    firstHeader: { marginTop: spacing.xs },
    formCard: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  });
