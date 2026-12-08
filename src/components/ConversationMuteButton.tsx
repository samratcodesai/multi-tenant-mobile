import React, { useEffect } from 'react'
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native'
import { createElement } from 'react'
import { useRoute } from '@react-navigation/native'
import type { RouteProp } from '@react-navigation/native'
import { conversationUrl } from '../navigation/linking'
import type { RootStackParamList } from '../navigation/types'
import { ChatCallButtons } from './ChatCallButtons'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { useDMsStore } from '../stores/dmsStore'
import { useNotificationsStore } from '../stores/notificationsStore'
import { usePalette } from '../theme'

function ConversationShareButton() {
  const palette = usePalette()
  const route = useRoute<RouteProp<RootStackParamList, 'Channel' | 'DirectMessage'>>()
  const kind = route.name === 'Channel' ? 'channel' : 'dm'
  const conversationId = 'channelId' in route.params ? route.params.channelId : route.params.userId
  const channel = useChannelsStore((state) => state.channels.find((item) => item.id === conversationId))
  const user = useDMsStore((state) => state.users.find((item) => item.id === conversationId))
  const title = kind === 'channel' ? '#' + (channel?.name ?? 'channel') : user?.name ?? 'direct message'

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Share conversation"
      onPress={async () => {
        try {
          await Share.share({ title: 'Share ' + title, message: 'Open ' + title + ' in MultiTenant: ' + conversationUrl(kind, conversationId) })
        } catch (error) {
          Alert.alert('Share conversation', error instanceof Error ? error.message : 'The conversation link could not be shared.')
        }
      }}
      style={styles.button}
    >
      <Text style={[styles.buttonText, { color: palette.accent }]}>Share</Text>
    </Pressable>
  )
}

export function ConversationMuteButton() {
  const palette = usePalette()
  const route = useRoute<RouteProp<RootStackParamList, 'Channel' | 'DirectMessage'>>()
  const kind = route.name === 'Channel' ? 'channel' : 'dm'
  const conversationId = 'channelId' in route.params ? route.params.channelId : route.params.userId
  const ownId = useAuthStore((state) => state.user?.id)
  const loaded = useNotificationsStore((state) => state.loaded)
  const loading = useNotificationsStore((state) => state.loading)
  const error = useNotificationsStore((state) => state.error)
  const saving = useNotificationsStore((state) => state.saving)
  const muted = useNotificationsStore((state) =>
    (kind === 'channel' ? state.mutedChannels : state.mutedDms).includes(conversationId),
  )

  useEffect(() => {
    if (!loaded && !loading && !error) useNotificationsStore.getState().load()
  }, [loaded, loading, error])

  if (kind === 'dm' && conversationId === ownId) return null

  const label = muted ? 'Unmute conversation' : 'Mute conversation'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !loaded || loading || saving, checked: muted }}
      disabled={!loaded || loading || saving}
      onPress={async () => {
        const result = await useNotificationsStore.getState().save({ kind, conversationId, muted: !muted })
        if (!result.ok) Alert.alert('Notification settings', result.message ?? 'The setting could not be saved.')
      }}
      style={[styles.button, !loaded || loading || saving ? styles.disabled : undefined]}
    >
      <Text style={[styles.buttonText, { color: palette.accent }]}>{muted ? 'Unmute' : 'Mute'}</Text>
    </Pressable>
  )
}

function ConversationHeaderActions() {
  const route = useRoute()
  return (
    <View style={styles.actions}>
      {route.name === 'DirectMessage' ? <ChatCallButtons /> : null}
      <ConversationShareButton />
      <ConversationMuteButton />
    </View>
  )
}

export const conversationHeaderRight = () => createElement(ConversationHeaderActions)

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center' },
  button: { paddingHorizontal: 8, paddingVertical: 6 },
  buttonText: { fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.5 },
})
