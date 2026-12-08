import { useEffect } from 'react'
import { AppState } from 'react-native'
import { z } from 'zod'
import { getSocket } from '../lib/socket'
import { parsePresenceEntries, parsePresenceEntry } from '../lib/presence'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { invalidateChannel, useMessagesStore } from '../stores/messagesStore'
import { invalidateDMs, useDMsStore } from '../stores/dmsStore'
import { useGroupsStore } from '../stores/groupsStore'
import { useOrgStore } from '../stores/orgStore'
import { useTypingStore } from '../stores/typingStore'
import { useUnreadStore } from '../stores/unreadStore'
import { useStatusStore } from '../stores/statusStore'
import { useActivityStore } from '../stores/activityStore'

const HEARTBEAT_MS = 60_000
const typingSchema = z.object({ userId: z.string(), name: z.string().optional(), channelId: z.string().nullable() })
const groupEventSchema = z.object({ groupId: z.string() })
const hiddenSchema = z.object({ messageId: z.string() })
// socket.io listeners receive untyped payloads; every handler validates its own.
type Handler = (value: unknown) => void

function loadEverything() {
  void useOrgStore.getState().fetchOrg()
  void useChannelsStore.getState().fetchChannels()
  void useDMsStore.getState().fetchUsers()
  void useGroupsStore.getState().load()
  void useUnreadStore.getState().refresh()
  void useActivityStore.getState().sync()
}

/** Registers every global socket listener once per signed-in token, mirroring the web AppLayout. */
export function useRealtime() {
  const token = useAuthStore((state) => state.token)

  useEffect(() => {
    if (!token) return
    const socket = getSocket(token)
    const auth = useAuthStore.getState
    loadEverything()
    let activityTimer: ReturnType<typeof setTimeout> | undefined
    const onActivity = () => {
      clearTimeout(activityTimer)
      activityTimer = setTimeout(() => {
        if (auth().token === token) useActivityStore.getState().sync()
      }, 75)
    }

    let firstConnect = true
    const onConnect = () => {
      useChannelsStore.getState().joinAll()
      socket.emit('presence:sync')
      if (firstConnect) {
        firstConnect = false
        return
      }
      // Messages may have been missed while disconnected.
      invalidateChannel()
      invalidateDMs()
      loadEverything()
    }
    const onTyping = (active: boolean) => (value: unknown) => {
      const parsed = typingSchema.safeParse(value)
      if (!parsed.success || parsed.data.userId === auth().user?.id) return
      const key = parsed.data.channelId ?? 'dm:' + parsed.data.userId
      const typing = useTypingStore.getState()
      if (active) typing.start(key, parsed.data.userId, parsed.data.name ?? 'Someone')
      else typing.stop(key, parsed.data.userId)
    }
    const onPresence = (fallback: 'available' | 'offline') => (value: unknown) => {
      const entry = parsePresenceEntry(value, fallback)
      if (entry) useDMsStore.getState().setUserPresence(entry)
    }

    const handlers: Record<string, Handler> = {
      connect: onConnect,
      disconnect: () => useStatusStore.setState({ own: null }),
      'presence:self': useStatusStore.getState().receive,
      'message:new': (value: unknown) => {
        useMessagesStore.getState().receive(value)
        const typing = z.object({ userId: z.string(), channelId: z.string() }).safeParse(value)
        if (typing.success) useTypingStore.getState().stop(typing.data.channelId, typing.data.userId)
      },
      'message:updated': (value: unknown) => useMessagesStore.getState().update(value),
      'dm:new': (value: unknown) => {
        useDMsStore.getState().receive(value)
        const sender = z.object({ senderId: z.string() }).safeParse(value)
        if (sender.success) useTypingStore.getState().stop('dm:' + sender.data.senderId, sender.data.senderId)
      },
      'dm:updated': (value: unknown) => useDMsStore.getState().update(value),
      'dm:hidden': (value: unknown) => {
        const parsed = hiddenSchema.safeParse(value)
        if (parsed.success) useDMsStore.getState().markHidden(parsed.data.messageId)
      },
      'channel:new': (value: unknown) => useChannelsStore.getState().addChannel(value),
      'unread:changed': () => {
        void useUnreadStore.getState().refresh()
      },
      'activity:changed': onActivity,
      'presence:bulk': (value: unknown) => useDMsStore.getState().setPresence(parsePresenceEntries(value, 'available')),
      'presence:online': onPresence('available'),
      'presence:status': onPresence('available'),
      'presence:offline': onPresence('offline'),
      'typing:start': onTyping(true),
      'typing:stop': onTyping(false),
      'group:message': (value: unknown) => {
        useGroupsStore.getState().receive(value)
        void useGroupsStore.getState().load()
      },
      'group:changed': (value: unknown) => {
        const parsed = groupEventSchema.safeParse(value)
        const groups = useGroupsStore.getState()
        void groups.load()
        if (parsed.success && groups.details[parsed.data.groupId]) void groups.detail(parsed.data.groupId)
      },
      'group:read': () => {
        void useGroupsStore.getState().load()
      },
      'users:changed': () => {
        void useDMsStore.getState().fetchUsers()
      },
      'org:changed': () => {
        void useOrgStore.getState().fetchOrg()
      },
      'session:changed': () => {
        void auth().refreshSession()
      },
    }
    Object.entries(handlers).forEach(([event, handler]) => socket.on(event, handler))
    if (socket.connected) onConnect()

    // Tells the server the person is really here, so automatic "away" follows genuine idleness.
    const heartbeat = setInterval(() => {
      if (AppState.currentState === 'active') socket.emit('presence:active')
    }, HEARTBEAT_MS)
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      socket.emit('presence:active')
      if (!socket.connected) socket.connect()
      void useUnreadStore.getState().refresh()
      void useActivityStore.getState().sync()
    })

    return () => {
      Object.entries(handlers).forEach(([event, handler]) => socket.off(event, handler))
      clearInterval(heartbeat)
      clearTimeout(activityTimer)
      appState.remove()
    }
  }, [token])
}
