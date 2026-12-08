import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useRoute } from '@react-navigation/native'
import type { RouteProp } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Avatar } from '../components/Avatar'
import { Composer } from '../components/Composer'
import { conversationHeaderRight } from '../components/ConversationMuteButton'
import { ConversationShell } from '../components/ConversationShell'
import { MessageList } from '../components/MessageList'
import type { ChatRow } from '../components/MessageList'
import { emptyPage } from '../lib/history'
import { formatLastSeen, presenceLabels } from '../lib/presence'
import { emitTyping, sendDirectMessage } from '../lib/send'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import type { DMMessage } from '../stores/dmsStore'
import { typingLabel, useTypingStore } from '../stores/typingStore'
import { useUnreadStore } from '../stores/unreadStore'
import { usePalette } from '../theme'

/** Registered once as the stack header title; reads the conversation from the route so it never remounts. */
export function DMHeaderTitle() {
  const palette = usePalette()
  const { userId } = useRoute<RouteProp<RootStackParamList, 'DirectMessage'>>().params
  const me = useAuthStore((state) => state.user)
  const partner = useDMsStore((state) => state.users.find((user) => user.id === userId))
  const presence = useDMsStore((state) => state.statuses[userId])
  const presenceReady = useDMsStore((state) => state.presenceReady)
  const self = userId === me?.id
  const name = partner?.name ?? 'Direct message'
  const status = presenceReady ? presence?.status ?? 'offline' : undefined
  const detail = self
    ? 'Notes to self'
    : status === 'offline'
    ? formatLastSeen(presence?.lastSeenAt ?? partner?.lastSeenAt) ?? 'Offline'
    : status
    ? presenceLabels[status] + (presence?.message ? ' \u00B7 ' + presence.message : '')
    : null
  return (
    <View style={styles.header}>
      <Avatar name={name} imageUrl={partner?.avatarUrl} size={32} status={self ? undefined : status} />
      <View style={styles.headerText}>
        <Text numberOfLines={1} style={[styles.title, { color: palette.foreground }]}>
          {self ? name + ' (you)' : name}
        </Text>
        {detail && (
          <Text numberOfLines={1} style={[styles.detail, { color: palette.textSecondary }]}>
            {detail}
          </Text>
        )}
      </View>
    </View>
  )
}

export function DirectMessageScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'DirectMessage'>) {
  const { userId } = route.params
  const me = useAuthStore((state) => state.user)
  const partner = useDMsStore((state) => state.users.find((user) => user.id === userId))
  const messages = useDMsStore((state) => state.byUser[userId])
  const page = useDMsStore((state) => state.pages[userId]) ?? emptyPage
  const typing = useTypingStore((state) => state.byConversation['dm:' + userId])
  const self = userId === me?.id
  const name = partner?.name ?? 'Direct message'
  const [replyTo, setReplyTo] = useState<DMMessage | null>(null)

  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: conversationHeaderRight })
  }, [navigation, userId])

  useEffect(() => {
    if (!page.loaded) void useDMsStore.getState().fetchLatest(userId)
  }, [userId, page.loaded])

  const rows = useMemo<ChatRow[]>(
    () =>
      (messages ?? []).map((message) => ({
        ...message,
        authorId: message.senderId,
        authorName: message.senderName,
        quote: message.replyTo,
      })),
    [messages],
  )
  const avatars = useMemo(() => ({ [userId]: partner?.avatarUrl }), [userId, partner?.avatarUrl])

  const newestVisible = useCallback(
    (row: ChatRow) => {
      const latest = rows[rows.length - 1]
      if (row.sequence && latest?.id === row.id) void useUnreadStore.getState().markRead('dm', userId, row.id, row.sequence)
    },
    [rows, userId],
  )

  if (!me) return null
  return (
    <ConversationShell
      typing={self ? null : typingLabel(typing)}
      composer={
        <Composer
          placeholder={self ? 'Jot something down' : 'Message ' + name}
          attachmentKind="dm"
          conversationId={userId}
          replyTo={replyTo}
          onClearReply={() => setReplyTo(null)}
          onSend={(content, attachments, _mentionedUserIds, replyToId) => {
            const quoted = replyTo && replyToId
              ? { senderName: replyTo.senderName, content: replyTo.content, ...(replyTo.deletedAt ? { deleted: true } : {}) }
              : undefined
            return sendDirectMessage(userId, content, { attachments, replyToId, replyTo: quoted })
          }}
          onTyping={self ? undefined : (active) => emitTyping(active, { receiverId: userId })}
        />
      }
    >
      <MessageList
        rows={rows}
        ownId={me.id}
        bubbles
        avatars={avatars}
        page={page}
        onLoadOlder={() => void useDMsStore.getState().fetchOlder(userId)}
        onRetry={() => void useDMsStore.getState().fetchLatest(userId)}
        onNewestVisible={newestVisible}
        actions={{
          onEdit: (row, content) => {
            const message = useDMsStore.getState().byUser[userId]?.find((item) => item.id === row.id)
            return message ? useDMsStore.getState().changeMessage(message, content) : Promise.reject(new Error('Message is no longer available.'))
          },
          onDelete: (row) => {
            const message = useDMsStore.getState().byUser[userId]?.find((item) => item.id === row.id)
            return message ? useDMsStore.getState().changeMessage(message) : Promise.reject(new Error('Message is no longer available.'))
          },
          onHide: (row) => {
            const message = useDMsStore.getState().byUser[userId]?.find((item) => item.id === row.id)
            return message ? useDMsStore.getState().hideMessage(message) : Promise.reject(new Error('Message is no longer available.'))
          },
          onReact: (row, emoji, active) => {
            const message = useDMsStore.getState().byUser[userId]?.find((item) => item.id === row.id)
            return message ? useDMsStore.getState().react(message, emoji, active) : Promise.reject(new Error('Message is no longer available.'))
          },
          onReply: (row) => {
            const message = useDMsStore.getState().byUser[userId]?.find((item) => item.id === row.id)
            if (message) setReplyTo(message)
          },
        }}
        empty={self ? 'Your private space for notes, links and drafts.' : 'Say hello to ' + name + '.'}
      />
    </ConversationShell>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 260 },
  headerText: { flexShrink: 1 },
  title: { fontSize: 16, fontWeight: '700' },
  detail: { fontSize: 12 },
})
