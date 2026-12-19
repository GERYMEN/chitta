import React, { useMemo, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, ToastAndroid, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { confirmDialog, showDialog } from '../../../shared/ui';
import { SectionHeader, SettingsCard, SettingsRow, RowDivider } from '../../../shared/ui';
import { Icon } from '../../../shared/icons';
import { HeaderBackButton, HeaderSpacer } from '../../../shared/ui/HeaderBackButton';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { RootStackParamList } from '../../../app/navigation/routes';
import { THEME_MODES, ThemeModeSetting, setThemeMode, useThemeModeStore } from '../../../theme/themeMode';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { useRedacted } from '../../../shared/privacy/redaction';
import { NotificationSettingsRows } from '../../notifications/components/NotificationSettingsRows';
import { MeaningRulesSection } from '../../meaning/components/MeaningRulesSection';
import { useBackupStore } from '../../backup/backupStore';
import { lastBackupLabel } from '../../backup/backupLabels';
import { useSmsReaderStore } from '../../sms-sync/smsReaderStore';
import { effectiveAutoRead } from '../../sms-sync/autoRead/autoReadRules';
import { rulesAboutLabel } from '../../sms-sync/rules/rulesLoader';
import { useSmsSyncActions } from '../../sms-sync/useSmsSyncActions';
import { SyncStartEditor } from '../../sms-sync/components/SyncStartEditor';
import { estimateWindowCount } from '../../sms-sync/syncSms';
import {
  classifyStartChange,
  gapConfirmMessage,
  gapConfirmTitle,
  laterStartMessage,
  SmsSyncStartMode,
  syncStartLabel,
} from '../../../domain/settings/smsSyncStart.rules';
import {
  APP_LOCK_TIMEOUTS,
  AppLockTimeout,
  disableAppLock,
  enableAppLock,
  getAppLockConfig,
  readSecuritySettings,
  setAppLockTimeout,
  setHideAmounts,
  setSecureScreen,
} from '../../security/securitySettings';
import { exportApprovedTransactionsCsv } from '../../security/exportService';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/**
 * App settings (Home gear → here). Config only — profile, People & IOUs and the
 * Home-coupled SMS actions (sync start, re-read, replay tour) stay in the
 * profile sheet. Every handler talks to its store/service directly, so this
 * screen has no Home dependency.
 */
export function SettingsScreen() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const navigation = useNavigation<Nav>();
  useRedacted();

  const autoReadSetting = useSmsReaderStore(state => state.autoReadSetting);
  const receiveGranted = useSmsReaderStore(state => state.receiveGranted);
  const autoReadOn = effectiveAutoRead(autoReadSetting, receiveGranted);
  const [togglingAutoRead, setTogglingAutoRead] = useState(false);

  // SMS sync start + re-read (moved from the profile sheet).
  const { handleSyncSms, handleRescan } = useSmsSyncActions();
  const smsSyncStartMode = useTransactionsStore(state => state.smsSyncStartMode);
  const smsSyncStartAt = useTransactionsStore(state => state.smsSyncStartAt);
  const [editingStart, setEditingStart] = useState(false);
  const [savingStart, setSavingStart] = useState(false);

  async function handleSaveStart(mode: SmsSyncStartMode, startAt: string | null) {
    const store = useTransactionsStore.getState();
    const oldStartAt = store.smsSyncStartAt;
    const change = classifyStartChange(oldStartAt, startAt);
    setSavingStart(true);
    try {
      if (change.kind === 'earlier') {
        const estimate = await estimateWindowCount(change.gap).catch(() => null);
        setEditingStart(false);
        const ok = await confirmDialog({
          title: gapConfirmTitle(startAt, oldStartAt),
          message: gapConfirmMessage(estimate),
          icon: 'calendar-start',
          confirmLabel: 'Scan',
        });
        if (ok) {
          await handleSyncSms({
            window: change.gap,
            kind: 'gap',
            onCompleted: () => useTransactionsStore.getState().setSmsSyncStart(mode, startAt),
          });
        }
        return;
      }
      await store.setSmsSyncStart(mode, startAt);
      setEditingStart(false);
      if (change.kind === 'later') {
        showDialog({
          title: 'SMS sync start changed',
          message: laterStartMessage(startAt),
          icon: 'calendar-start',
        });
      } else {
        ToastAndroid.show('Settings saved', ToastAndroid.SHORT);
      }
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    } finally {
      setSavingStart(false);
    }
  }

  const hideAmounts = useRedacted();
  const [secureScreen, setSecureScreenState] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [appLockOn, setAppLockOn] = useState(false);
  const [appLockTimeout, setAppLockTimeoutState] = useState<AppLockTimeout>('immediate');
  const themeMode = useThemeModeStore(state => state.mode);
  const lastBackupAt = useBackupStore(state => state.lastBackupAt);

  useEffect(() => {
    useBackupStore.getState().load();
    readSecuritySettings()
      .then(s => setSecureScreenState(s.secureScreen))
      .catch(() => undefined);
    setAppLockOn(getAppLockConfig().enabled);
    setAppLockTimeoutState(getAppLockConfig().timeout);
    useSmsReaderStore.getState().load().catch(() => undefined);
  }, []);

  async function handleThemeMode(next: ThemeModeSetting) {
    try {
      await setThemeMode(next);
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    }
  }
  async function handleHideAmounts(on: boolean) {
    try {
      await setHideAmounts(on);
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    }
  }
  async function handleAppLock(on: boolean) {
    try {
      if (!on) {
        await disableAppLock();
        setAppLockOn(false);
        return;
      }
      const result = await enableAppLock();
      if (result.ok) {
        setAppLockOn(true);
      } else {
        showDialog({
          title: 'Set up a screen lock first',
          message:
            result.reason === 'unavailable'
              ? 'App lock is not available right now. Try again in a moment.'
              : 'App lock uses your fingerprint, face or screen lock. Set one up in your phone Settings, then turn App lock on.',
          icon: 'lock-alert-outline',
          actions: [{ label: 'OK', variant: 'primary' }],
        });
      }
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    }
  }
  async function handleAppLockTimeout(timeout: AppLockTimeout) {
    try {
      await setAppLockTimeout(timeout);
      setAppLockTimeoutState(timeout);
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    }
  }
  async function handleSecureScreen(on: boolean) {
    try {
      await setSecureScreen(on);
      setSecureScreenState(on);
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    }
  }
  async function handleExportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const outcome = await exportApprovedTransactionsCsv();
      if (outcome.saved) {
        ToastAndroid.show(`Exported ${outcome.rows} transactions`, ToastAndroid.SHORT);
      }
    } catch {
      ToastAndroid.show('Could not export — please try again.', ToastAndroid.LONG);
    } finally {
      setExporting(false);
    }
  }
  async function handleAutoRead(on: boolean) {
    setTogglingAutoRead(true);
    try {
      const result = await useSmsReaderStore.getState().setAutoRead(on);
      if (result === 'blocked') {
        showDialog({
          title: 'SMS permission blocked',
          message: 'To read new SMS automatically, open Settings and allow SMS permission for Chittaa.',
          icon: 'shield-alert-outline',
          actions: [
            { label: 'Cancel', variant: 'ghost' },
            { label: 'Open Settings', variant: 'primary', onPress: () => Linking.openSettings() },
          ],
        });
      } else if (result === 'denied') {
        ToastAndroid.show('Not turned on — SMS permission was not allowed', ToastAndroid.LONG);
      }
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    } finally {
      setTogglingAutoRead(false);
    }
  }

  const trackColor = { true: c.primaryContainer, false: c.surfaceContainerHigh };
  const thumbColor = c.onBrand;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <HeaderBackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>Settings</Text>
        <HeaderSpacer />
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* SECURITY & PRIVACY */}
        <SectionHeader label="Security & Privacy" style={styles.firstHeader} />
        <SettingsCard>
          <SettingsRow
            icon="lock-outline"
            title="App lock"
            caption="Ask for fingerprint, face or screen lock to open"
            testID="settings-app-lock-row"
            right={
              <Switch
                value={appLockOn}
                onValueChange={handleAppLock}
                trackColor={trackColor}
                thumbColor={thumbColor}
                accessibilityLabel={`App lock. ${appLockOn ? 'On' : 'Off. Turn on'}`}
                testID="settings-app-lock-switch"
              />
            }
          />
          {appLockOn ? (
            <View style={styles.chipRow} testID="settings-app-lock-timeout-row">
              <Text style={styles.chipRowLabel}>Lock again</Text>
              {APP_LOCK_TIMEOUTS.map(option => {
                const selected = option === appLockTimeout;
                const label = option === 'immediate' ? 'Right away' : option === '1' ? 'After 1 min' : 'After 5 min';
                return (
                  <Chip
                    key={option}
                    label={label}
                    selected={selected}
                    testID={`settings-app-lock-timeout-${option}`}
                    onPress={() => handleAppLockTimeout(option)}
                    styles={styles}
                  />
                );
              })}
            </View>
          ) : null}
          <RowDivider />
          <SettingsRow
            icon="eye-off-outline"
            title="Private mode"
            caption="Hides amounts, names, notes and card numbers"
            testID="settings-hide-amounts-row"
            right={
              <Switch
                value={hideAmounts}
                onValueChange={handleHideAmounts}
                trackColor={trackColor}
                thumbColor={thumbColor}
                accessibilityLabel={`Private mode. ${hideAmounts ? 'On' : 'Off. Turn on'}`}
                testID="settings-hide-amounts-switch"
              />
            }
          />
          <RowDivider />
          <SettingsRow
            icon="shield-lock-outline"
            title="Hide in recents and block screenshots"
            caption="Takes effect right away"
            testID="settings-secure-screen-row"
            right={
              <Switch
                value={secureScreen}
                onValueChange={handleSecureScreen}
                trackColor={trackColor}
                thumbColor={thumbColor}
                accessibilityLabel={`Hide in recents and block screenshots. ${secureScreen ? 'On' : 'Off. Turn on'}`}
                testID="settings-secure-screen-switch"
              />
            }
          />
        </SettingsCard>

        {/* NOTIFICATIONS */}
        <SectionHeader label="Notifications" />
        <SettingsCard>
          <NotificationSettingsRows visible />
        </SettingsCard>

        {/* SMS & TRANSACTIONS */}
        <SectionHeader label="SMS & Transactions" />
        <SettingsCard>
          <SettingsRow
            icon="message-badge-outline"
            title="Read new SMS automatically"
            caption={
              autoReadOn
                ? 'New bank SMS go to Pending on their own'
                : receiveGranted
                  ? 'Off — use Sync SMS'
                  : 'Off — Turn on to allow reading new SMS'
            }
            testID="settings-auto-read-row"
            right={
              <Switch
                value={autoReadOn}
                disabled={togglingAutoRead}
                onValueChange={handleAutoRead}
                trackColor={trackColor}
                thumbColor={thumbColor}
                accessibilityLabel={`Read new SMS automatically. ${autoReadOn ? 'On' : 'Off. Turn on'}`}
                testID="settings-auto-read-switch"
              />
            }
          />
          <RowDivider />
          <SettingsRow
            icon="calendar-start"
            title={`SMS sync starts: ${syncStartLabel(smsSyncStartAt)}`}
            caption="Where Sync SMS begins reading"
            testID="settings-sync-start-row"
            onPress={() => setEditingStart(open => !open)}
            right={<Icon name={editingStart ? 'chevron-up' : 'chevron-down'} size={22} color={c.outline} />}
          />
          {editingStart ? (
            <View style={styles.inlinePanel}>
              <SyncStartEditor
                currentMode={smsSyncStartMode}
                currentStartAt={smsSyncStartAt}
                saving={savingStart}
                onSave={handleSaveStart}
              />
            </View>
          ) : null}
          <RowDivider />
          <SettingsRow
            icon="message-text-clock-outline"
            title="Re-read messages with the new reader"
            caption={`From ${syncStartLabel(smsSyncStartAt)} · existing items stay as they are`}
            testID="settings-rescan-row"
            onPress={handleRescan}
            chevron
          />
          <RowDivider />
          <MeaningRulesSection />
        </SettingsCard>

        {/* APPEARANCE */}
        <SectionHeader label="Appearance" />
        <SettingsCard>
          <SettingsRow icon="theme-light-dark" title="Theme" caption="System follows your phone" testID="settings-theme-row" />
          <View style={styles.chipRow} testID="settings-theme-options">
            {THEME_MODES.map(option => {
              const selected = option === themeMode;
              const label = option === 'system' ? 'System' : option === 'light' ? 'Light' : 'Dark';
              return (
                <Chip
                  key={option}
                  label={label}
                  selected={selected}
                  testID={`settings-theme-${option}`}
                  onPress={() => handleThemeMode(option)}
                  styles={styles}
                />
              );
            })}
          </View>
        </SettingsCard>

        {/* DATA & BACKUP */}
        <SectionHeader label="Data & Backup" />
        <SettingsCard>
          <SettingsRow icon="history" title="Activity" caption="Every approval, edit and deletion" testID="settings-activity-row" onPress={() => navigation.navigate('Activity')} chevron />
          <RowDivider />
          <SettingsRow
            icon="file-document-outline"
            title="Export transactions (CSV)"
            caption="Approved transactions, saved where you choose"
            testID="settings-export-csv-row"
            disabled={exporting}
            onPress={handleExportCsv}
            chevron
          />
          <RowDivider />
          <SettingsRow
            icon="eye-off-outline"
            title="Hidden accounts"
            caption="Accounts you chose to ignore · Un-ignore"
            testID="settings-hidden-accounts-row"
            onPress={() => navigation.navigate('IgnoredAccounts')}
            chevron
          />
          <RowDivider />
          <SettingsRow
            icon="shield-lock-outline"
            title="Back up data"
            caption={lastBackupLabel(lastBackupAt)}
            testID="settings-backup-row"
            onPress={() => navigation.navigate('Backup')}
            chevron
          />
          <RowDivider />
          <SettingsRow
            icon="database-import-outline"
            title="Restore from backup"
            caption="Replace all data with a backup file"
            testID="settings-restore-row"
            onPress={() => navigation.navigate('Restore')}
            destructive
            chevron
          />
        </SettingsCard>

        {/* ABOUT */}
        <SectionHeader label="About" />
        <SettingsCard>
          <SettingsRow icon="information-outline" title="About" caption={rulesAboutLabel()} testID="settings-about" />
        </SettingsCard>
      </ScrollView>
    </SafeAreaView>
  );
}

function Chip({
  label,
  selected,
  onPress,
  testID,
  styles,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      testID={testID}
      style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = (c: ColorTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
    headerTitle: { ...typography.headlineSm, fontSize: 16, color: c.onSurface, flex: 1, textAlign: 'center' },
    content: { paddingHorizontal: spacing.screen, paddingTop: 0, paddingBottom: spacing.xl * 2 },
    firstHeader: { marginTop: spacing.sm },
    inlinePanel: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
    chipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
    },
    chipRowLabel: { ...typography.bodyMd, color: c.onSurfaceVariant },
    chip: {
      minHeight: 36,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: c.outline,
    },
    chipOn: { backgroundColor: c.primaryContainer, borderColor: c.primaryContainer },
    chipText: { ...typography.labelLg, color: c.onSurface },
    chipTextOn: { color: c.onBrand },
  });
