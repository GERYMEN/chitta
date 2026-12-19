import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { MainTabs } from './MainTabs';
import { TransactionDetailScreen } from '../../features/transactions/screens/TransactionDetailScreen';
import { AddRecordScreen } from '../../features/transactions/screens/AddRecordScreen';
import { EditTransactionScreen } from '../../features/transactions/screens/EditTransactionScreen';
import { AddAccountScreen } from '../../features/accounts/screens/AddAccountScreen';
import { SmsSuggestionsScreen } from '../../features/sms-sync/screens/SmsSuggestionsScreen';
import { OnboardingScreen } from '../../features/onboarding/screens/OnboardingScreen';
import { ProfileSetupScreen } from '../../features/onboarding/screens/ProfileSetupScreen';
import { PermissionsScreen } from '../../features/onboarding/screens/PermissionsScreen';
import { SyncStartScreen } from '../../features/onboarding/screens/SyncStartScreen';
import { ActivityScreen } from '../../features/activity/screens/ActivityScreen';
import { CategoriesScreen } from '../../features/categories/screens/CategoriesScreen';
import { UncategorisedScreen } from '../../features/categories/screens/UncategorisedScreen';
import { ReviewScreen } from '../../features/review/screens/ReviewScreen';
import { InsightsScreen } from '../../features/insights/screens/InsightsScreen';
import { SettingsScreen } from '../../features/settings/screens/SettingsScreen';
import { BackupScreen } from '../../features/backup/screens/BackupScreen';
import { RestoreScreen } from '../../features/backup/screens/RestoreScreen';
import { IgnoredAccountsScreen } from '../../features/sms-sync/screens/IgnoredAccountsScreen';
import { NotUnderstoodScreen } from '../../features/sms-sync/screens/NotUnderstoodScreen';
import { BillsScreen } from '../../features/bills/screens/BillsScreen';
import { AddBillScreen } from '../../features/bills/screens/AddBillScreen';
import { UpcomingScreen } from '../../features/upcoming/screens/UpcomingScreen';
import { BudgetsScreen } from '../../features/budgets/screens/BudgetsScreen';
import { SetBudgetScreen } from '../../features/budgets/screens/SetBudgetScreen';
import { PeopleScreen } from '../../features/iou/screens/PeopleScreen';
import { PersonIousScreen } from '../../features/iou/screens/PersonIousScreen';
import { RootStackParamList } from './routes';

const Stack = createNativeStackNavigator<RootStackParamList>();

type RootNavigatorProps = {
  initialRouteName: 'Tabs' | 'Onboarding';
};

export function RootNavigator({ initialRouteName }: RootNavigatorProps) {
  return (
    <Stack.Navigator initialRouteName={initialRouteName} screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Onboarding" component={OnboardingScreen} />
      <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} />
      <Stack.Screen name="Permissions" component={PermissionsScreen} />
      <Stack.Screen name="SyncStart" component={SyncStartScreen} />
      <Stack.Screen name="Tabs" component={MainTabs} />
      <Stack.Screen
        name="TransactionDetail"
        component={TransactionDetailScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="AddRecord"
        component={AddRecordScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="EditTransaction"
        component={EditTransactionScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="AddAccount"
        component={AddAccountScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="SmsSuggestions"
        component={SmsSuggestionsScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="Activity"
        component={ActivityScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="Categories"
        component={CategoriesScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="Uncategorised"
        component={UncategorisedScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="Review"
        component={ReviewScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="Insights"
        component={InsightsScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen name="Settings" component={SettingsScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="Backup" component={BackupScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="Restore" component={RestoreScreen} options={{ presentation: 'card' }} />
      <Stack.Screen
        name="NotUnderstood"
        component={NotUnderstoodScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen
        name="IgnoredAccounts"
        component={IgnoredAccountsScreen}
        options={{ presentation: 'card' }}
      />
      <Stack.Screen name="Bills" component={BillsScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="AddBill" component={AddBillScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="EditBill" component={AddBillScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="Budgets" component={BudgetsScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="SetBudget" component={SetBudgetScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="People" component={PeopleScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="PersonIous" component={PersonIousScreen} options={{ presentation: 'card' }} />
      <Stack.Screen name="Upcoming" component={UpcomingScreen} options={{ presentation: 'card' }} />
    </Stack.Navigator>
  );
}
