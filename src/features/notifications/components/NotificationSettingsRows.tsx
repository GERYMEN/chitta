import React, { useMemo, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, ToastAndroid, View } from 'react-native';
import { SettingsRow, RowDivider } from '../../../shared/ui';
import { radii, spacing, typography, useColors, ColorTokens } from '../../../theme';
import { NotificationSettings } from '../../../domain/notifications/notifications.rules';
import {
  NOTIF_BILLS_KEY,
  NOTIF_RECURRING_KEY,
  NOTIF_WEEKLY_KEY,
  NotificationTypeKey,
  readNotificationSettings,
} from '../notificationConfig';
import { setNotificationType, setWeeklyDay, setWeeklyHour } from '../notificationSettings';
import { showNotificationsNotAllowed } from '../permissionPrompt';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = [8, 9, 12, 18, 20];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;

const ROWS: Array<{ key: NotificationTypeKey; field: 'bills' | 'recurring' | 'weekly'; title: string; caption: string; icon: string; id: string }> = [
  { key: NOTIF_BILLS_KEY, field: 'bills', title: 'Bill reminders', caption: 'When a bill is due or overdue', icon: 'file-document-alert-outline', id: 'bills' },
  { key: NOTIF_RECURRING_KEY, field: 'recurring', title: 'Recurring payment reminders', caption: 'For the payments you pick with "Remind me?"', icon: 'calendar-clock', id: 'recurring' },
  { key: NOTIF_WEEKLY_KEY, field: 'weekly', title: 'Weekly summary', caption: 'Spent this week and what is pending', icon: 'chart-box-outline', id: 'weekly' },
];

const DEFAULTS: NotificationSettings = { bills: false, recurring: false, weekly: false, weeklyDay: 0, weeklyHour: 9 };

/**
 * R8b: the three opt-in notification toggles (all OFF by default) plus the
 * weekly day / hour. Turning the first one on asks for notification permission.
 * Amounts are left out of every notification while Private mode is on.
 */
export function NotificationSettingsRows({ visible }: { visible: boolean }) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [settings, setSettings] = useState<NotificationSettings>(DEFAULTS);

  const reload = useCallback(() => {
    readNotificationSettings()
      .then(setSettings)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (visible) reload();
  }, [visible, reload]);

  async function guarded(action: () => Promise<void>) {
    try {
      await action();
    } catch {
      ToastAndroid.show('Could not save settings — please try again.', ToastAndroid.LONG);
    }
    reload();
  }

  function onToggle(key: NotificationTypeKey, on: boolean) {
    return guarded(async () => {
      const result = await setNotificationType(key, on);
      if (!result.ok) showNotificationsNotAllowed(result.reason);
    });
  }

  return (
    <>
      {ROWS.map((row, index) => {
        const on = settings[row.field];
        return (
          <View key={row.key}>
            {index > 0 ? <RowDivider /> : null}
            <SettingsRow
              icon={row.icon}
              title={row.title}
              caption={row.caption}
              testID={`settings-notif-${row.id}-row`}
              right={
                <Switch
                  value={on}
                  onValueChange={next => onToggle(row.key, next)}
                  trackColor={{ true: c.primaryContainer, false: c.surfaceContainerHigh }}
                  thumbColor={c.onBrand}
                  accessibilityLabel={`${row.title}. ${on ? 'On' : 'Off. Turn on'}`}
                  testID={`settings-notif-${row.id}-switch`}
                />
              }
            />
            {row.field === 'weekly' && on ? (
              <View style={styles.chips} testID="settings-notif-weekly-when">
                <Text style={styles.caption}>Day</Text>
                {DAYS.map((label, day) => (
                  <Chip
                    key={label}
                    label={label}
                    selected={day === settings.weeklyDay}
                    testID={`settings-notif-weekly-day-${day}`}
                    onPress={() => guarded(() => setWeeklyDay(day))}
                  />
                ))}
                <Text style={styles.caption}>Time</Text>
                {HOURS.map(h => (
                  <Chip
                    key={h}
                    label={hourLabel(h)}
                    selected={h === settings.weeklyHour}
                    testID={`settings-notif-weekly-hour-${h}`}
                    onPress={() => guarded(() => setWeeklyHour(h))}
                  />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

function Chip({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID: string }) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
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

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
    borderRadius: radii.default,
    backgroundColor: c.surfaceContainerLow,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: c.surfaceContainerLowest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  title: { ...typography.labelLg, color: c.onSurface },
  caption: { ...typography.bodyMd, color: c.onSurfaceVariant },
  chips: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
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
