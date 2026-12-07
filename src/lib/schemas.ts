import { z } from 'zod'

export const REACTION_OPTIONS = [
  { id: 'like', emoji: '\u{1F44D}', label: 'Like' },
  { id: 'heart', emoji: '\u{2764}\u{FE0F}', label: 'Heart' },
  { id: 'laugh', emoji: '\u{1F602}', label: 'Laugh' },
  { id: 'surprised', emoji: '\u{1F62E}', label: 'Surprised' },
  { id: 'sad', emoji: '\u{1F622}', label: 'Sad' },
  { id: 'celebrate', emoji: '\u{1F389}', label: 'Celebrate' },
] as const
export type ReactionType = (typeof REACTION_OPTIONS)[number]['id']

const reactionUsers = z.array(z.string().uuid())
export const reactionsSchema = z.object({
  like: reactionUsers.optional(),
  heart: reactionUsers.optional(),
  laugh: reactionUsers.optional(),
  surprised: reactionUsers.optional(),
  sad: reactionUsers.optional(),
  celebrate: reactionUsers.optional(),
})
export type Reactions = z.infer<typeof reactionsSchema>

export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024
export const attachmentSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(180),
  mime: z.string().min(1),
  size: z.number().int().positive().max(MAX_ATTACHMENT_SIZE),
})
export type Attachment = z.infer<typeof attachmentSchema>

export const identityImageUrlSchema = z
  .string()
  .regex(/^\/identity-images\/[a-f0-9-]{36}$/i)
  .nullable()

export const sequenceSchema = z.string().regex(/^[1-9]\d{0,18}$/)

export const mutationFields = {
  revision: z.number().int().positive().optional(),
  editedAt: z.string().nullable().optional(),
  deletedAt: z.string().nullable().optional(),
  reactions: reactionsSchema.optional(),
  attachments: z.array(attachmentSchema).max(5).optional(),
}

export interface MutableMessage {
  id: string
  sequence?: string
  createdAt: string
  revision?: number
  editedAt?: string | null
  deletedAt?: string | null
  reactions?: Reactions
  attachments?: Attachment[]
}

export function preferRevision<T extends MutableMessage>(current: T | undefined, incoming: T): T {
  return current && (current.deletedAt || (current.revision ?? 1) > (incoming.revision ?? 1)) ? current : incoming
}

export function compareMessages(a: MutableMessage, b: MutableMessage) {
  if (a.sequence && b.sequence) {
    const left = BigInt(a.sequence),
      right = BigInt(b.sequence)
    return left < right ? -1 : left > right ? 1 : 0
  }
  if (a.sequence !== b.sequence) return a.sequence ? -1 : 1
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

/** Adds or replaces rows by id (and by the optimistic tempId), keeping the newest revision, sorted by sequence. */
export function mergeRows<T extends MutableMessage>(current: readonly T[], incoming: readonly (T & { tempId?: string })[]) {
  const rows = new Map(current.map((row) => [row.id, row]))
  for (const row of incoming) {
    if (row.tempId) rows.delete(row.tempId)
    rows.set(row.id, preferRevision(rows.get(row.id), row))
  }
  return [...rows.values()].sort(compareMessages)
}

export function latestSequenced<T extends MutableMessage>(rows: readonly T[]) {
  for (let index = rows.length - 1; index >= 0; index--) if (rows[index].sequence) return rows[index]
  return null
}
