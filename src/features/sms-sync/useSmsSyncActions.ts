import { useCallback } from 'react';
import { Linking, ToastAndroid } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../app/navigation/routes';
import { showDialog } from '../../shared/ui';
import type { SyncWindow } from '../../domain/settings/smsSyncStart.rules';
import { useTransactionsStore } from '../transactions/state/transactionsStore';
import { SmsSyncError } from './syncSms';
import { runSmsSync } from './syncRunner';
import { formatSyncToast } from './syncToast';
import { rescanWindow, useSmsReaderStore } from './smsReaderStore';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export interface SyncGap {
  window: SyncWindow;
  onCompleted: () => Promise<void>;
  kind?: 'rescan' | 'gap';
}

/**
 * Shared Sync-SMS actions (used by Home and Settings so the flow — permissions,
 * toasts, suggestion navigation, errors — lives in one place). The scan runs via
 * the global syncRunner store, so progress shows on Home's balance card wherever
 * the scan is started.
 */
export function useSmsSyncActions() {
  const navigation = useNavigation<Nav>();

  const handleSyncSms = useCallback(
    async (gap?: SyncGap) => {
      try {
        const result = await runSmsSync(gap ? { window: gap.window, kind: gap.kind } : {});
        if (!result) {
          ToastAndroid.show('A scan is already running.', ToastAndroid.SHORT);
          return;
        }
        if (result.declined) return;
        if (gap) {
          if (result.cancelled) {
            ToastAndroid.show(
              gap.kind === 'rescan' || gap.kind === 'gap'
                ? formatSyncToast(result)
                : `${formatSyncToast(result)} · start date not changed`,
              ToastAndroid.LONG,
            );
          } else {
            await gap.onCompleted();
            ToastAndroid.show(formatSyncToast(result), ToastAndroid.LONG);
          }
        } else {
          ToastAndroid.show(formatSyncToast(result), ToastAndroid.LONG);
        }
        if (result.suggestions.length > 0) {
          navigation.navigate('SmsSuggestions', { runId: result.suggestionRunId });
        }
      } catch (error) {
        if (error instanceof SmsSyncError) {
          if (error.code === 'permission-denied') {
            showDialog({
              title: 'SMS permission needed',
              message:
                'Allow SMS access to sync transactions. You can grant it the next time you tap Sync SMS.',
              icon: 'message-lock-outline',
              actions: [{ label: 'OK', variant: 'primary' }],
            });
          } else if (error.code === 'permission-permanently-denied') {
            showDialog({
              title: 'SMS permission blocked',
              message:
                'SMS access was denied with "Don\'t ask again". To enable it, open Settings and allow SMS permission for Chittaa.',
              icon: 'shield-alert-outline',
              actions: [
                { label: 'Cancel', variant: 'ghost' },
                { label: 'Open Settings', variant: 'primary', onPress: () => Linking.openSettings() },
              ],
            });
          } else if (error.code === 'no-accounts') {
            showDialog({
              title: 'Add an account first',
              message: 'Add a money source before syncing SMS.',
              icon: 'wallet-plus-outline',
              actions: [
                { label: 'Cancel', variant: 'ghost' },
                {
                  label: 'Go to Accounts',
                  variant: 'primary',
                  onPress: () => navigation.navigate('Tabs', { screen: 'Accounts' }),
                },
              ],
            });
          } else {
            ToastAndroid.show('Sync failed — please try again.', ToastAndroid.LONG);
          }
        } else {
          ToastAndroid.show('Sync failed — please try again.', ToastAndroid.LONG);
        }
      }
    },
    [navigation],
  );

  const handleRescan = useCallback(async () => {
    const start = useTransactionsStore.getState().smsSyncStartAt;
    await handleSyncSms({
      window: rescanWindow(start, Date.now()),
      kind: 'rescan',
      onCompleted: () => useSmsReaderStore.getState().markReaderSeen(),
    });
  }, [handleSyncSms]);

  return { handleSyncSms, handleRescan };
}
