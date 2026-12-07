import React, { useEffect, useLayoutEffect, useMemo } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Composer } from '../components/Composer'
import { ConversationShell } from '../components/ConversationShell'
import { MessageList } from '../components/MessageList'
import type { ChatRow } from '../components/MessageList'
import { emptyPage } from '../lib/history'
import { sendChannelMessage } from '../lib/send'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useMessagesStore } from '../stores/messagesStore'

export function ThreadScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'Thread'>) {
  const { channelId, rootMessageId } = route.params
  const me = useAuthStore((state) => state.user)
  const users = useDMsStore((state) => state.users)
  const messages = useMessagesStore((state) => state.byThread[rootMessageId])
  const page = useMessagesStore((state) => state.threadPages[rootMessageId]) ?? emptyPage
  const replyCount = useMessagesStore((state) => state.replyCounts[rootMessageId] ?? 0)
  const root = messages?.find((message) => message.id === rootMessageId)

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Thread' + (replyCount ? ' · ' + replyCount : '') })
  }, [navigation, replyCount])

  useEffect(() => {
    if (!page.loaded) void useMessagesStore.getState().fetchThreadLatest(channelId, rootMessageId)
  }, [channelId, rootMessageId, page.loaded])

  const avatars = useMemo(() => Object.fromEntries(users.map((user) => [user.id, user.avatarUrl])), [users])
  const rows = useMemo<ChatRow[]>(
    () =>
      (messages ?? []).map((message) => ({
        ...message,
        authorId: message.userId,
        authorName: message.userName,
        replyCount: message.id === rootMessageId ? replyCount : undefined,
      })),
    [messages, replyCount, rootMessageId],
  )

  if (!me) return null
  return (
    <ConversationShell
      typing={null}
      composer={
        <Composer
          placeholder="Reply in thread"
          attachmentKind="channel"
          conversationId={channelId}
          mentionUsers={users}
          onSend={(content, attachments, mentionedUserIds) =>
            sendChannelMessage(channelId, content, { attachments, mentionedUserIds, parentMessageId: rootMessageId })
          }
        />
      }
    >
      <MessageList
        rows={rows}
        ownId={me.id}
        bubbles={false}
        avatars={avatars}
        page={page}
        onLoadOlder={() => void useMessagesStore.getState().fetchThreadOlder(channelId, rootMessageId)}
        onRetry={() => void useMessagesStore.getState().fetchThreadLatest(channelId, rootMessageId)}
        onNewestVisible={() => undefined}
        actions={{
          isThread: true,
          onEdit: (row, content) => {
            const message = useMessagesStore.getState().byThread[rootMessageId]?.find((item) => item.id === row.id)
            return message ? useMessagesStore.getState().changeMessage(message, content) : Promise.reject(new Error('Message is no longer available.'))
          },
          onDelete: (row) => {
            const message = useMessagesStore.getState().byThread[rootMessageId]?.find((item) => item.id === row.id)
            return message ? useMessagesStore.getState().changeMessage(message) : Promise.reject(new Error('Message is no longer available.'))
          },
          onReact: (row, emoji, active) => {
            const message = useMessagesStore.getState().byThread[rootMessageId]?.find((item) => item.id === row.id)
            return message ? useMessagesStore.getState().react(message, emoji, active) : Promise.reject(new Error('Message is no longer available.'))
          },
        }}
        empty={root?.deletedAt ? 'This thread is no longer available.' : 'No replies yet. Start the conversation.'}
      />
    </ConversationShell>
  )
}
