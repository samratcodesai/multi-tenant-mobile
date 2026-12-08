import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { ActionButton, Note } from '../components/FormControls'
import { Composer } from '../components/Composer'
import { ConversationShell } from '../components/ConversationShell'
import { MessageList } from '../components/MessageList'
import type { ChatRow } from '../components/MessageList'
import { emptyPage } from '../lib/history'
import { uuid } from '../lib/http'
import type { Attachment } from '../lib/schemas'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useGroupsStore } from '../stores/groupsStore'

export function GroupScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'Group'>) {
  const { groupId } = route.params
  const me = useAuthStore((state) => state.user)
  const group = useGroupsStore((state) => state.groups.find((item) => item.id === groupId))
  const detail = useGroupsStore((state) => state.details[groupId])
  const boundary = group?.sinceSequence
  const messages = useGroupsStore((state) => state.byGroup[groupId])
  const page = useGroupsStore((state) => state.pages[groupId]) ?? emptyPage
  const users = useDMsStore((state) => state.users)
  // Reused for a retry of the same draft so the server never stores it twice.
  const clientId = useRef(uuid())

  useLayoutEffect(() => {
    const members = detail?.members.length
    navigation.setOptions({ title: (group?.name ?? detail?.name ?? 'Group') + (members ? ' (' + members + ')' : '') })
  }, [navigation, group?.name, detail])

  useEffect(() => {
    if (boundary !== undefined) void useGroupsStore.getState().detail(groupId)
  }, [groupId, boundary])
  useEffect(() => {
    if (group && !page.loaded) void useGroupsStore.getState().fetchLatest(groupId)
  }, [groupId, group, page.loaded])

  const avatars = useMemo(() => Object.fromEntries(users.map((user) => [user.id, user.avatarUrl])), [users])
  const rows = useMemo<ChatRow[]>(
    () =>
      (messages ?? []).map((message) => ({
        ...message,
        authorId: message.senderId,
        authorName: message.senderName,
      })),
    [messages],
  )

  const newestVisible = useCallback(
    (row: ChatRow) => {
      const latest = rows[rows.length - 1]
      if (row.sequence && latest?.id === row.id && (group?.unreadCount ?? 0) > 0) void useGroupsStore.getState().read(groupId, row.sequence)
    },
    [rows, groupId, group?.unreadCount],
  )

  async function send(content: string, attachments: Attachment[]) {
    const result = await useGroupsStore.getState().send(
      groupId,
      content,
      clientId.current,
      attachments.map((file) => file.id),
    )
    if (result.ok) clientId.current = uuid()
    return result
  }

  if (!me) return null
  if (!group) return <Note text="This group is no longer available to you." />
  return (
    <ConversationShell
      typing={null}
      composer={<Composer placeholder={'Message ' + (group?.name ?? 'group')} attachmentKind="group" conversationId={groupId} onSend={send} />}
    >
      <ActionButton label="Manage group members" onPress={() => navigation.navigate('GroupMembers', { groupId })} />
      <MessageList
        rows={rows}
        ownId={me.id}
        bubbles={false}
        avatars={avatars}
        page={page}
        onLoadOlder={() => void useGroupsStore.getState().fetchOlder(groupId)}
        onRetry={() => void useGroupsStore.getState().fetchLatest(groupId)}
        onNewestVisible={newestVisible}
        actions={{
          onEdit: async (row, content) => {
            const message = useGroupsStore.getState().byGroup[groupId]?.find((item) => item.id === row.id)
            if (!message) throw new Error('Message is no longer available.')
            const result = await useGroupsStore.getState().mutate(message, content)
            if (!result.ok) throw new Error(result.message)
          },
          onDelete: async (row) => {
            const message = useGroupsStore.getState().byGroup[groupId]?.find((item) => item.id === row.id)
            if (!message) throw new Error('Message is no longer available.')
            const result = await useGroupsStore.getState().mutate(message)
            if (!result.ok) throw new Error(result.message)
          },
          onReact: async (row, emoji, active) => {
            const message = useGroupsStore.getState().byGroup[groupId]?.find((item) => item.id === row.id)
            if (!message) throw new Error('Message is no longer available.')
            const result = await useGroupsStore.getState().react(message, emoji, active)
            if (!result.ok) throw new Error(result.message)
          },
        }}
        empty="No messages in this group yet."
      />
    </ConversationShell>
  )
}
