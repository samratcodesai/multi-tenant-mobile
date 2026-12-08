import React, { useEffect } from 'react'
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { ActionButton, Note } from '../components/FormControls'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { useDMsStore } from '../stores/dmsStore'
import { useNotificationsStore } from '../stores/notificationsStore'
import { usePalette } from '../theme'

export function NotificationPreferencesScreen() {
  const palette = usePalette()
  const userId = useAuthStore((state) => state.user?.id)
  const channels = useChannelsStore((state) => state.channels)
  const users = useDMsStore((state) => state.users)
  const settings = useNotificationsStore()
  const load = useNotificationsStore((state) => state.load)

  useEffect(() => {
    if (!settings.loaded && !settings.loading && !settings.error) void load()
  }, [settings.loaded, settings.loading, settings.error, load])

  const mutedItems = [
    ...settings.mutedChannels.map((id) => ({
      id,
      kind: 'channel' as const,
      label: '#' + (channels.find((channel) => channel.id === id)?.name ?? 'Channel'),
    })),
    ...settings.mutedDms.filter((id) => id !== userId).map((id) => ({
      id,
      kind: 'dm' as const,
      label: users.find((person) => person.id === id)?.name ?? 'Direct message',
    })),
  ]

  return (
    <ScrollView contentContainerStyle={styles.content} style={{ backgroundColor: palette.background }}>
      {!settings.loaded && !settings.error && <Note text="Loading notification settings..." />}
      {settings.error && (
        <View style={styles.section}>
          <Note text={settings.error} error />
          <ActionButton label={settings.loading ? 'Retrying...' : 'Retry'} disabled={settings.loading} onPress={() => void settings.load(true)} />
        </View>
      )}
      {settings.loaded && (
        <>
          <View style={[styles.section, { backgroundColor: palette.surface }]}>
            <Text style={[styles.heading, { color: palette.foreground }]}>Alerts and push notifications</Text>
            <Text style={{ color: palette.textSecondary }}>
              Control in-app alerts and configured mobile push notifications for direct messages, mentions, meeting updates and private task updates. This does not change unread badges or your Activity feed.
            </Text>
            <View style={styles.switchRow}>
              <Text style={[styles.label, { color: palette.foreground }]}>Enable alerts</Text>
              <Switch
                accessibilityLabel="Enable alerts"
                value={settings.alertsEnabled}
                disabled={settings.saving}
                onValueChange={(alertsEnabled) => void settings.save({ alertsEnabled })}
                trackColor={{ true: palette.accent }}
              />
            </View>
            {settings.doNotDisturb && (
              <Note text="Alerts are paused while your status is Do not disturb. Unread badges and Activity keep updating. Change your status to resume alerts." />
            )}
            <Note text="Changes apply to your account across devices. Muted conversations do not alert or contribute to Chats unread badges; Activity items remain available." />
          </View>

          <View style={styles.section}>
            <Text style={[styles.heading, { color: palette.foreground }]}>Muted conversations</Text>
            {mutedItems.length === 0 ? (
              <Note text="No muted conversations." />
            ) : mutedItems.map((item) => (
              <View key={item.kind + ':' + item.id} style={[styles.mutedRow, { borderBottomColor: palette.border }]}>
                <Text numberOfLines={1} style={[styles.label, styles.mutedName, { color: palette.foreground }]}>{item.label}</Text>
                <ActionButton
                  label="Unmute"
                  disabled={settings.saving}
                  onPress={() => void settings.save({ kind: item.kind, conversationId: item.id, muted: false })}
                />
              </View>
            ))}
          </View>
          {settings.actionError && (
            <View style={styles.section}>
              <Note text={settings.actionError} error />
              <ActionButton label={settings.saving ? 'Retrying...' : 'Retry change'} disabled={settings.saving} onPress={() => void settings.retrySave()} />
            </View>
          )}
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  section: { gap: 10 },
  heading: { fontSize: 18, fontWeight: '700' },
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { fontSize: 15, fontWeight: '600' },
  mutedRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  mutedName: { flex: 1 },
})
