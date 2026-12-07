import { z } from 'zod'

export const publicStatusSchema = z.enum(['available', 'busy', 'do_not_disturb', 'away', 'in_call', 'offline'])
export type PublicStatus = z.infer<typeof publicStatusSchema>
export const MAX_STATUS_MESSAGE_LENGTH = 100

export const presenceLabels: Record<PublicStatus, string> = {
  available: 'Available',
  busy: 'Busy',
  do_not_disturb: 'Do not disturb',
  away: 'Away',
  in_call: 'In a call',
  offline: 'Offline',
}

export interface PresenceInfo {
  status: PublicStatus
  message: string | null
  lastSeenAt?: string | null
}
export interface PresenceEntry extends PresenceInfo {
  userId: string
}

const entrySchema = z.object({
  userId: z.string().min(1),
  status: publicStatusSchema.optional(),
  statusMessage: z.string().max(MAX_STATUS_MESSAGE_LENGTH).nullable().optional().catch(null),
  lastSeenAt: z.string().nullable().optional().catch(null),
})

/** One entry from the server; a bad entry never discards a whole snapshot. */
export function parsePresenceEntry(value: unknown, fallback?: PublicStatus): PresenceEntry | null {
  const parsed = entrySchema.safeParse(value)
  const status = parsed.success ? parsed.data.status ?? fallback : undefined
  if (!parsed.success || !status) return null
  return {
    userId: parsed.data.userId,
    status,
    message: parsed.data.statusMessage ?? null,
    ...(parsed.data.lastSeenAt !== undefined ? { lastSeenAt: parsed.data.lastSeenAt } : {}),
  }
}

export function parsePresenceEntries(value: unknown, fallback: PublicStatus): PresenceEntry[] {
  return Array.isArray(value) ? value.flatMap((item) => parsePresenceEntry(item, fallback) ?? []) : []
}

export function formatLastSeen(lastSeenAt: string | null | undefined, now = Date.now()) {
  if (!lastSeenAt) return null
  const timestamp = Date.parse(lastSeenAt)
  if (!Number.isFinite(timestamp)) return null
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000))
  if (minutes < 1) return 'Last seen just now'
  if (minutes < 60) return 'Last seen ' + minutes + (minutes === 1 ? ' minute ago' : ' minutes ago')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return 'Last seen ' + hours + (hours === 1 ? ' hour ago' : ' hours ago')
  const days = Math.floor(hours / 24)
  if (days === 1) return 'Last seen yesterday'
  if (days < 7) return 'Last seen ' + days + ' days ago'
  return 'Last seen ' + new Date(timestamp).toLocaleDateString()
}
