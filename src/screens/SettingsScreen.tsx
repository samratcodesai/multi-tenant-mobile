import React from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../navigation/types'
import { Avatar } from '../components/Avatar'
import { ActionButton } from '../components/FormControls'
import { API_URL } from '../config'
import { presenceLabels } from '../lib/presence'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useOrgStore } from '../stores/orgStore'
import { useStatusStore } from '../stores/statusStore'
import { usePalette } from '../theme'

const roleLabels: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', super_admin: 'Platform admin' }

export function SettingsScreen() {
  const palette = usePalette()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const org = useOrgStore((state) => state.org)
  const presence = useDMsStore((state) => (user ? state.statuses[user.id] : undefined))
  const ownStatus = useStatusStore((state) => state.own)

  if (!user) return null

  function confirmLogout() {
    Alert.alert('Sign out?', 'You will need your password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: logout },
    ])
  }

  const row = (label: string, value: string) => (
    <View style={[styles.row, { borderBottomColor: palette.border }]}>
      <Text style={{ color: palette.textSecondary, fontSize: 14 }}>{label}</Text>
      <Text numberOfLines={1} style={[styles.value, { color: palette.foreground }]}>
        {value}
      </Text>
    </View>
  )

  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profile}>
          <Avatar name={user.name} imageUrl={user.avatarUrl} size={88} status={presence?.status} />
          <Text style={[styles.name, { color: palette.foreground }]}>{user.name}</Text>
          <Text style={{ color: palette.textSecondary }}>{user.email}</Text>
        </View>
        <View style={[styles.card, { backgroundColor: palette.surface }]}>
          {row('Workspace', org?.name ?? '-')}
          {row('Role', roleLabels[user.role ?? 'member'] ?? 'Member')}
          {row(
            'Status',
            ownStatus ? (ownStatus.status === 'appear_offline' ? 'Appear offline' : presenceLabels[ownStatus.status]) +
              (ownStatus.message ? ' \u00B7 ' + ownStatus.message : '') : 'Connecting...',
          )}
        </View>
        <View style={styles.actions}>
          <ActionButton label="Profile and account" onPress={() => navigation.navigate('Account')} />
          {user.role === 'owner' && <ActionButton label="Organization settings" onPress={() => navigation.navigate('OrganizationSettings')} />}
          {(user.role === 'owner' || user.role === 'admin') && <ActionButton label="Manage workspace members" onPress={() => navigation.navigate('WorkspaceMembers')} />}
          <ActionButton label="Status and status message" onPress={() => navigation.navigate('Status')} />
          <ActionButton label="Notification preferences" onPress={() => navigation.navigate('NotificationPreferences')} />
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={confirmLogout}
          style={({ pressed }) => [
            styles.logout,
            { backgroundColor: pressed ? palette.dangerSubtle : palette.surface, borderColor: palette.danger },
          ]}
        >
          <Text style={{ color: palette.danger, fontWeight: '700', fontSize: 16 }}>Sign out</Text>
        </Pressable>
        <Text style={[styles.server, { color: palette.textSecondary }]}>{API_URL.replace(/^https?:\/\//, '')}</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  profile: { alignItems: 'center', gap: 4, marginVertical: 24 },
  name: { fontSize: 22, fontWeight: '800', marginTop: 10 },
  card: { borderRadius: 12, paddingHorizontal: 16 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  value: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  actions: { gap: 8, marginTop: 12 },
  logout: { marginTop: 28, height: 50, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  server: { textAlign: 'center', fontSize: 12, marginTop: 16 },
})
