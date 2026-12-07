import React from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Avatar } from '../components/Avatar'
import { API_URL } from '../config'
import { presenceLabels } from '../lib/presence'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useOrgStore } from '../stores/orgStore'
import { usePalette } from '../theme'

const roleLabels: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', super_admin: 'Platform admin' }

export function SettingsScreen() {
  const palette = usePalette()
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const org = useOrgStore((state) => state.org)
  const presence = useDMsStore((state) => (user ? state.statuses[user.id] : undefined))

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
            presence ? presenceLabels[presence.status] + (presence.message ? ' \u00B7 ' + presence.message : '') : 'Connecting...',
          )}
        </View>
        <Text style={[styles.note, { color: palette.textSecondary }]}>
          Profile photo, password and status editing are coming to the mobile app soon. You can change them in the web app now.
        </Text>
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
  note: { fontSize: 13, marginTop: 12, marginHorizontal: 4 },
  logout: { marginTop: 28, height: 50, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  server: { textAlign: 'center', fontSize: 12, marginTop: 16 },
})
