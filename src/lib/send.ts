import { z } from 'zod'
import { uuid } from './http'
import type { Result } from './http'
import { getSocket } from './socket'
import { useAuthStore } from '../stores/authStore'
import { messageSchema, useMessagesStore } from '../stores/messagesStore'
import { dmMessageSchema, useDMsStore } from '../stores/dmsStore'
import type { Attachment } from './schemas'

const ackSchema = z.union([
  z.object({ ok: z.literal(true), message: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().optional() }),
])

function emitWithAck(event: string, payload: object) {
  const token = useAuthStore.getState().token
  if (!token) return Promise.reject(new Error('Sign in again.'))
  return getSocket(token)
    .timeout(10000)
    .emitWithAck(event, payload)
    .then(
      (ack: unknown) => {
        const parsed = ackSchema.safeParse(ack)
        if (!parsed.success) throw new Error('The server did not confirm the message.')
        if (!parsed.data.ok) throw new Error(parsed.data.error ?? 'Message could not be sent.')
        return parsed.data.message
      },
      () => {
        throw new Error('The server did not answer in time. Check your connection and retry.')
      },
    )
}

export async function sendChannelMessage(
  channelId: string,
  content: string,
  options: { attachments?: Attachment[]; mentionedUserIds?: string[]; parentMessageId?: string } = {},
): Promise<Result> {
  const user = useAuthStore.getState().user
  if (!user) return { ok: false, message: 'Sign in again.' }
  const tempId = uuid()
  const store = useMessagesStore.getState()
  // Shown straight away without a sequence; the server echo replaces it by tempId.
  store.addMessage({
    id: tempId,
    userId: user.id,
    userName: user.name,
    content,
    channelId,
    createdAt: new Date().toISOString(),
    attachments: options.attachments,
    parentMessageId: options.parentMessageId,
  })
  try {
    const saved = messageSchema.parse(
      await emitWithAck('message:send', {
        channelId,
        content,
        tempId,
        mentionedUserIds: options.mentionedUserIds ?? [],
        parentMessageId: options.parentMessageId,
        attachmentIds: (options.attachments ?? []).map((file) => file.id),
      }),
    )
    store.addMessage({ ...saved, tempId })
    return { ok: true }
  } catch (error) {
    useMessagesStore.getState().removeTemp(channelId, tempId)
    return { ok: false, message: error instanceof Error ? error.message : 'Message could not be sent.' }
  }
}

export async function sendDirectMessage(
  receiverId: string,
  content: string,
  options: { attachments?: Attachment[]; replyToId?: string; replyTo?: { senderName: string; content: string; deleted?: boolean } } = {},
): Promise<Result> {
  const user = useAuthStore.getState().user
  if (!user) return { ok: false, message: 'Sign in again.' }
  const tempId = uuid()
  const store = useDMsStore.getState()
  store.addMessage({
    id: tempId,
    senderId: user.id,
    senderName: user.name,
    receiverId,
    content,
    createdAt: new Date().toISOString(),
    attachments: options.attachments,
    replyTo: options.replyToId && options.replyTo ? { id: options.replyToId, ...options.replyTo } : undefined,
  })
  try {
    const saved = dmMessageSchema.parse(await emitWithAck('dm:send', {
      receiverId,
      content,
      tempId,
      replyToMessageId: options.replyToId,
      attachmentIds: (options.attachments ?? []).map((file) => file.id),
    }))
    store.addMessage({ ...saved, tempId })
    return { ok: true }
  } catch (error) {
    useDMsStore.getState().removeTemp(receiverId, tempId)
    return { ok: false, message: error instanceof Error ? error.message : 'Message could not be sent.' }
  }
}

export function emitTyping(active: boolean, target: { channelId: string } | { receiverId: string }) {
  const token = useAuthStore.getState().token
  if (token) getSocket(token).emit(active ? 'typing:start' : 'typing:stop', target)
}
