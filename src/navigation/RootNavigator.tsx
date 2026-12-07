import React from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native'
import type { Theme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { useRealtime } from '../hooks/useRealtime'
import { ChannelScreen } from '../screens/ChannelScreen'
import { ChatsScreen } from '../screens/ChatsScreen'
import { DMHeaderTitle, DirectMessageScreen } from '../screens/DirectMessageScreen'
import { GroupScreen } from '../screens/GroupScreen'
import { LoginScreen } from '../screens/LoginScreen'
import { SettingsScreen } from '../screens/SettingsScreen'
import { ThreadScreen } from '../screens/ThreadScreen'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { useDMsStore } from '../stores/dmsStore'
import { useGroupsStore } from '../stores/groupsStore'
import { useUnreadStore } from '../stores/unreadStore'
import { useIsDark, usePalette } from '../theme'
import type { MainTabParamList, RootStackParamList } from './types'

const Stack = createNativeStackNavigator<RootStackParamList>()
const Tabs = createBottomTabNavigator<MainTabParamList>()

function TabIcon({ glyph, color }: { glyph: string; color: string }) {
  return <Text style={{ color, fontSize: 20 }}>{glyph}</Text>
}
const chatsIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{1F4AC}'} color={color} />
const dmHeaderTitle = () => <DMHeaderTitle />
const settingsIcon = ({ color }: { color: string }) => <TabIcon glyph={'\u{2699}\u{FE0F}'} color={color} />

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
      <Tabs.Screen name="Settings" component={SettingsScreen} options={{ tabBarIcon: settingsIcon }} />
    </Tabs.Navigator>
  )
}

function SignedIn() {
  useRealtime()
  const palette = usePalette()
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: palette.surface },
        headerTintColor: palette.accent,
        headerTitleStyle: { color: palette.foreground },
        contentStyle: { backgroundColor: palette.background },
      }}
    >
      <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
      <Stack.Screen name="Channel" component={ChannelScreen} />
      <Stack.Screen name="Thread" component={ThreadScreen} />
      <Stack.Screen name="DirectMessage" component={DirectMessageScreen} options={{ headerTitle: dmHeaderTitle }} />
      <Stack.Screen name="Group" component={GroupScreen} />
    </Stack.Navigator>
  )
}

export function RootNavigator() {
  const palette = usePalette()
  const dark = useIsDark()
  const hydrated = useAuthStore((state) => state.hydrated)
  const signedIn = useAuthStore((state) => !!state.token && !!state.user)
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
    <NavigationContainer theme={theme}>
      {signedIn ? (
        <SignedIn />
      ) : (
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Login" component={LoginScreen} />
        </Stack.Navigator>
      )}
    </NavigationContainer>
  )
}
