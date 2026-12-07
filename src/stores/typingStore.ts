import { create } from 'zustand'
import { onSessionReset } from '../lib/session'

const EXPIRY_MS = 3000

/** Conversation key: a channel id, or 'dm:' + the partner's user id. */
interface TypingState {
  byConversation: Record<string, Record<string, string>>
  start: (key: string, userId: string, name: string) => void
  stop: (key: string, userId: string) => void
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

export const useTypingStore = create<TypingState>((set, get) => ({
  byConversation: {},
  start: (key, userId, name) => {
    const timerKey = key + '|' + userId
    clearTimeout(timers.get(timerKey))
    // A lost typing:stop must not leave someone "typing" forever.
    timers.set(
      timerKey,
      setTimeout(() => get().stop(key, userId), EXPIRY_MS),
    )
    set((state) => ({ byConversation: { ...state.byConversation, [key]: { ...state.byConversation[key], [userId]: name } } }))
  },
  stop: (key, userId) => {
    const timerKey = key + '|' + userId
    clearTimeout(timers.get(timerKey))
    timers.delete(timerKey)
    set((state) => {
      if (!state.byConversation[key]?.[userId]) return state
      const people = { ...state.byConversation[key] }
      delete people[userId]
      return { byConversation: { ...state.byConversation, [key]: people } }
    })
  },
}))

export function typingLabel(people: Record<string, string> | undefined) {
  const names = Object.values(people ?? {})
  if (!names.length) return null
  if (names.length === 1) return names[0] + ' is typing...'
  if (names.length === 2) return names[0] + ' and ' + names[1] + ' are typing...'
  return 'Several people are typing...'
}

onSessionReset(() => {
  timers.forEach((timer) => clearTimeout(timer))
  timers.clear()
  useTypingStore.setState({ byConversation: {} })
})
