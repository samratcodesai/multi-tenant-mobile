import React from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native'
import type { Theme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { SafeAreaView } from 'react-native-safe-area-context'
import { groupHeaderRight } from '../components/ChatCallButtons'
import { ChatCallOverlay } from '../components/ChatCallOverlay'
import { useRealtime } from '../hooks/useRealtime'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { ChannelScreen } from '../screens/ChannelScreen'
import { ChatsScreen } from '../screens/ChatsScreen'
import { DMHeaderTitle, DirectMessageScreen } from '../screens/DirectMessageScreen'
import { GroupScreen } from '../screens/GroupScreen'
import { GroupMembersScreen } from '../screens/GroupMembersScreen'
import { AccountScreen } from '../screens/AccountScreen'
import { StatusScreen } from '../screens/StatusScreen'
import { ActivityScreen } from '../screens/ActivityScreen'
import { NotificationPreferencesScreen } from '../screens/NotificationPreferencesScreen'
import { OrganizationSettingsScreen } from '../screens/OrganizationSettingsScreen'
import { WorkspaceMembersScreen } from '../screens/WorkspaceMembersScreen'
import { PasswordSetupScreen } from '../screens/PasswordSetupScreen'
import { SharedFilesScreen } from '../screens/SharedFilesScreen'
import { TaskDetailScreen, TasksScreen } from '../screens/TasksScreen'
import { LoginScreen } from '../screens/LoginScreen'
import { SettingsScreen } from '../screens/SettingsScreen'
import { MessageSearchScreen } from '../screens/MessageSearchScreen'
import { MeetingsScreen } from '../screens/MeetingsScreen'
import { PlatformAdminScreen } from '../screens/PlatformAdminScreen'
import { PlatformOrganizationScreen } from '../screens/PlatformOrganizationScreen'
import { ThreadScreen } from '../screens/ThreadScreen'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { useDMsStore } from '../stores/dmsStore'
import { useGroupsStore } from '../stores/groupsStore'
import { useUnreadStore } from '../stores/unreadStore'
import { useActivityStore } from '../stores/activityStore'
import { useIsDark, usePalette } from '../theme'
import { linking } from './linking'
import { flushPendingNavigation, navigationRef } from './navigationRef'
import type { MainTabParamList, RootStackParamList } from './types'

const Stack = createNativeStackNavigator<RootStackParamList>()
const Tabs = createBottomTabNavigator<MainTabParamList>()
const styles = StyleSheet.create({ fill: { flex: 1 } })

function TabIcon({ glyph, color }: { glyph: string; color: string }) {
  return <Text style={{ color, fontSize: 20 }}>{glyph}</Text>
}
const chatsIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{1F4AC}'} color={color} />
const dmHeaderTitle = () => <DMHeaderTitle />
const settingsIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{2699}\u{FE0F}'} color={color} />
const activityIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{1F514}'} color={color} />
const filesIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{1F4C1}'} color={color} />
const tasksIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{2705}'} color={color} />
const meetingsIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{1F4C5}'} color={color} />

function useTotalUnread() {
  const channels = useChannelsStore((state) => state.channels)
  const users = useDMsStore((state) => state.users)
  const groups = useGroupsStore((state) => state.groups)
  const unread = useUnreadStore()
  // Only conversations the person can actually open count towards the badge.
  return (
    channels.reduce((sum, channel) => sum + (unread.channels[channel.id] ?? 0), 0) +
    users.reduce((sum, user) => sum + (unread.dms[user.id] ?? 0), 0) +
    groups.reduce((sum, group) => sum + group.unreadCount, 0)
  )
}

function MainTabs() {
  const palette = usePalette()
  const total = useTotalUnread()
  const activityCount = useActivityStore((state) => state.unreadCount)
  const activityError = useActivityStore((state) => state.countError)
  return (
    <Tabs.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.textSecondary,
        tabBarStyle: { backgroundColor: palette.surface, borderTopColor: palette.border },
      }}
    >
      <Tabs.Screen
        name="Chats"
        component={ChatsScreen}
        options={{
          tabBarIcon: chatsIcon,
          tabBarBadge: total > 0 ? (total > 99 ? '99+' : total) : undefined,
        }}
      />
      <Tabs.Screen name="Activity" component={ActivityScreen} options={{
        tabBarIcon: activityIcon,
        tabBarBadge: activityError ? '!' : activityCount > 0 ? (activityCount > 99 ? '99+' : activityCount) : undefined,
      }} />
      <Tabs.Screen name="Meetings" component={MeetingsScreen} options={{ tabBarIcon: meetingsIcon }} />
      <Tabs.Screen name="Files" component={SharedFilesScreen} options={{ tabBarIcon: filesIcon }} />
      <Tabs.Screen name="Tasks" component={TasksScreen} options={{ tabBarIcon: tasksIcon }} />
      <Tabs.Screen name="Settings" component={SettingsScreen} options={{ tabBarIcon: settingsIcon }} />
    </Tabs.Navigator>
  )
}

function SignedIn() {
  useRealtime()
  usePushNotifications()
  const palette = usePalette()
  return (
    <View style={styles.fill}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: palette.surface },
          headerTintColor: palette.accent,
          headerTitleStyle: { color: palette.foreground },
          contentStyle: { backgroundColor: palette.background },
        }}
      >
        <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen name="MessageSearch" component={MessageSearchScreen} options={{ title: 'Search messages' }} />
        <Stack.Screen name="PasswordSetup" component={PasswordSetupScreen} options={{ title: 'Set your password' }} />
        <Stack.Screen name="Channel" component={ChannelScreen} />
        <Stack.Screen name="Thread" component={ThreadScreen} />
        <Stack.Screen name="TaskDetail" component={TaskDetailScreen} options={{ title: 'Task details' }} />
        <Stack.Screen name="DirectMessage" component={DirectMessageScreen} options={{ headerTitle: dmHeaderTitle }} />
        <Stack.Screen name="Group" component={GroupScreen} options={{ headerRight: groupHeaderRight }} />
        <Stack.Screen name="GroupMembers" component={GroupMembersScreen}
          options={({ route }) => ({ title: route.params.groupId ? 'Group members' : 'Create group' })} />
        <Stack.Screen name="Account" component={AccountScreen} options={{ title: 'Profile and account' }} />
        <Stack.Screen name="Status" component={StatusScreen} options={{ title: 'Status' }} />
        <Stack.Screen name="NotificationPreferences" component={NotificationPreferencesScreen} options={{ title: 'Notifications' }} />
        <Stack.Screen name="OrganizationSettings" component={OrganizationSettingsScreen} options={{ title: 'Organization settings' }} />
        <Stack.Screen name="WorkspaceMembers" component={WorkspaceMembersScreen} options={{ title: 'Team members' }} />
      </Stack.Navigator>
      <ChatCallOverlay />
    </View>
  )
}

function PlatformAdminRoute({ navigation }: NativeStackScreenProps<RootStackParamList, 'PlatformAdmin'>) {
  const token = useAuthStore((state) => state.token)
  const palette = usePalette()
  if (!token) return null
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: palette.background }}>
      <PlatformAdminScreen token={token}
        onOpenOrganization={(organizationId) => navigation.navigate('PlatformOrganization', { organizationId })} />
    </SafeAreaView>
  )
}

function PlatformOrganizationRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'PlatformOrganization'>) {
  const token = useAuthStore((state) => state.token)
  const palette = usePalette()
  if (!token) return null
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: palette.background }}>
      <PlatformOrganizationScreen token={token} organizationId={route.params.organizationId}
        onBack={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('PlatformAdmin')} />
    </SafeAreaView>
  )
}

// Platform admins have no workspace, so the workspace chat shell and its realtime socket are never started.
function PlatformAdminSignedIn() {
  const palette = usePalette()
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.background } }}>
      <Stack.Screen name="PlatformAdmin" component={PlatformAdminRoute} />
      <Stack.Screen name="PlatformOrganization" component={PlatformOrganizationRoute} />
    </Stack.Navigator>
  )
}

export function RootNavigator() {
  const palette = usePalette()
  const dark = useIsDark()
  const hydrated = useAuthStore((state) => state.hydrated)
  const signedIn = useAuthStore((state) => !!state.token && !!state.user)
  const platformAdmin = useAuthStore((state) => state.user?.role === 'super_admin')
  const base = dark ? DarkTheme : DefaultTheme
  const theme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: palette.accent,
      background: palette.background,
      card: palette.surface,
      text: palette.foreground,
      border: palette.border,
      notification: palette.accent,
    },
  }

  if (!hydrated) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.background }}>
        <ActivityIndicator color={palette.accent} />
      </View>
    )
  }
  return (
    <NavigationContainer key={platformAdmin ? 'platform-admin' : 'workspace'} theme={theme} ref={navigationRef}
      onReady={flushPendingNavigation} linking={platformAdmin ? undefined : linking}>
      {signedIn ? (
        platformAdmin ? <PlatformAdminSignedIn /> : <SignedIn />
      ) : (
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="PasswordSetup" component={PasswordSetupScreen} options={{ headerShown: true, title: 'Set your password' }} />
        </Stack.Navigator>
      )}
    </NavigationContainer>
  )
}
