import React, { useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Composer } from '../components/Composer'
import { conversationHeaderRight } from '../components/ConversationMuteButton'
import { ConversationShell } from '../components/ConversationShell'
import { MessageList } from '../components/MessageList'
import type { ChatRow } from '../components/MessageList'
import { emptyPage } from '../lib/history'
import { emitTyping, sendChannelMessage } from '../lib/send'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { useDMsStore } from '../stores/dmsStore'
import { useMessagesStore } from '../stores/messagesStore'
import { typingLabel, useTypingStore } from '../stores/typingStore'
import { useUnreadStore } from '../stores/unreadStore'

export function ChannelScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'Channel'>) {
  const { channelId } = route.params
  const me = useAuthStore((state) => state.user)
  const channel = useChannelsStore((state) => state.channels.find((item) => item.id === channelId))
  const messages = useMessagesStore((state) => state.byChannel[channelId])
  const page = useMessagesStore((state) => state.pages[channelId]) ?? emptyPage
  const replyCounts = useMessagesStore((state) => state.replyCounts)
  const users = useDMsStore((state) => state.users)
  const typing = useTypingStore((state) => state.byConversation[channelId])

  useLayoutEffect(() => {
    navigation.setOptions({
      title: channel ? '# ' + channel.name : 'Channel',
      headerRight: conversationHeaderRight,
    })
  }, [navigation, channel, channelId])

  useEffect(() => {
    if (!page.loaded) void useMessagesStore.getState().fetchLatest(channelId)
  }, [channelId, page.loaded])

  const avatars = useMemo(() => Object.fromEntries(users.map((user) => [user.id, user.avatarUrl])), [users])
  // Thread replies belong to their thread, not the main channel timeline.
  const rows = useMemo<ChatRow[]>(
    () =>
      (messages ?? [])
        .filter((message) => !message.parentMessageId)
        .map((message) => ({
          ...message,
          authorId: message.userId,
          authorName: message.userName,
          replyCount: replyCounts[message.id] ?? 0,
        })),
    [messages, replyCounts],
  )

  const newestVisible = useCallback(
    (row: ChatRow) => {
      const latest = rows[rows.length - 1]
      if (row.sequence && latest?.id === row.id) void useUnreadStore.getState().markRead('channel', channelId, row.id, row.sequence)
    },
    [rows, channelId],
  )

  if (!me) return null
  return (
    <ConversationShell
      typing={typingLabel(typing)}
      composer={
        <Composer
          placeholder={'Message #' + (channel?.name ?? 'channel')}
          attachmentKind="channel"
          conversationId={channelId}
          mentionUsers={users}
          onSend={(content, attachments, mentionedUserIds) =>
            sendChannelMessage(channelId, content, { attachments, mentionedUserIds })
          }
          onTyping={(active) => emitTyping(active, { channelId })}
        />
      }
    >
      <MessageList
        rows={rows}
        ownId={me.id}
        bubbles={false}
        avatars={avatars}
        page={page}
        onLoadOlder={() => void useMessagesStore.getState().fetchOlder(channelId)}
        onRetry={() => void useMessagesStore.getState().fetchLatest(channelId)}
        onNewestVisible={newestVisible}
        actions={{
          onEdit: (row, content) => {
            const message = useMessagesStore.getState().byChannel[channelId]?.find((item) => item.id === row.id)
            return message ? useMessagesStore.getState().changeMessage(message, content) : Promise.reject(new Error('Message is no longer available.'))
          },
          onDelete: (row) => {
            const message = useMessagesStore.getState().byChannel[channelId]?.find((item) => item.id === row.id)
            return message ? useMessagesStore.getState().changeMessage(message) : Promise.reject(new Error('Message is no longer available.'))
          },
          onReact: (row, emoji, active) => {
            const message = useMessagesStore.getState().byChannel[channelId]?.find((item) => item.id === row.id)
            return message ? useMessagesStore.getState().react(message, emoji, active) : Promise.reject(new Error('Message is no longer available.'))
          },
          onThread: (rootMessageId) => navigation.navigate('Thread', { channelId, rootMessageId }),
        }}
        empty={'This is the start of #' + (channel?.name ?? 'this channel') + '.'}
      />
    </ConversationShell>
  )
}
