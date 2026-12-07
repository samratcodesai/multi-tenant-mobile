import { useEffect, useRef, useState } from 'react'
import { errorCodes, isErrorWithCode, pick, types } from '@react-native-documents/picker'
import type { DocumentPickerResponse } from '@react-native-documents/picker'
import { useAuthStore } from '../stores/authStore'
import { attachmentSchema } from '../lib/schemas'
import type { Attachment } from '../lib/schemas'
import { failure, query, request, uuid } from '../lib/http'

const MAX_ATTACHMENTS = 5
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024
const ALLOWED_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf', 'txt', 'csv', 'docx', 'xlsx', 'pptx', 'zip',
  'mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg', 'ogv', 'm4a', 'flac',
])

interface DraftFile {
  key: string
  name: string
  source: DocumentPickerResponse
  busy: boolean
  saved?: Attachment
  error?: string
}

function validate(file: DocumentPickerResponse) {
  if (!file.name || file.name.length > 180 || !file.size || file.size > MAX_ATTACHMENT_SIZE) {
    throw new Error('Choose a nonempty file with a name up to 180 characters and a size up to 10 MB.')
  }
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (!extension || !ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error('Unsupported file type. Choose an image, document, archive, video, or audio file.')
  }
}

export function useAttachmentDraft(kind: 'channel' | 'dm' | 'group', conversationId: string) {
  const token = useAuthStore((state) => state.token)
  const [files, setFiles] = useState<DraftFile[]>([])
  const [error, setError] = useState<string | null>(null)
  const current = useRef(files)
  const controllers = useRef(new Map<string, AbortController>())
  const session = useRef(0)

  const update = (next: DraftFile[]) => {
    current.current = next
    setFiles(next)
  }
  const patch = (key: string, changes: Partial<DraftFile>) => {
    update(current.current.map((file) => file.key === key ? { ...file, ...changes } : file))
  }

  useEffect(() => {
    const activeSession = ++session.current
    const activeControllers = controllers.current
    const sessionCounter = session
    current.current = []
    setFiles([])
    setError(null)
    return () => {
      if (sessionCounter.current === activeSession) sessionCounter.current++
      activeControllers.forEach((controller) => controller.abort())
      activeControllers.clear()
    }
  }, [kind, conversationId, token])

  async function upload(file: DocumentPickerResponse, key: string, activeSession: number) {
    if (!token) {
      patch(key, { busy: false, error: 'Sign in again before uploading.' })
      return
    }
    const controller = new AbortController()
    controllers.current.set(key, controller)
    try {
      const form = new FormData()
      form.append('file', { uri: file.uri, name: file.name ?? 'attachment', type: file.type ?? 'application/octet-stream' } as unknown as Blob)
      const uploaded = attachmentSchema.parse(await request(
        '/attachments' + query({ kind, conversationId }),
        token,
        { method: 'POST', form, timeoutMs: 90000, signal: controller.signal },
      ))
      if (activeSession === session.current) patch(key, { saved: uploaded, busy: false })
    } catch (reason) {
      if (activeSession === session.current) patch(key, { busy: false, error: failure(reason, 'Upload failed. Please retry.') })
    } finally {
      controllers.current.delete(key)
    }
  }

  async function select() {
    setError(null)
    try {
      const selected = await pick({ allowMultiSelection: true, type: [types.allFiles] })
      if (current.current.length + selected.length > MAX_ATTACHMENTS) {
        setError('Attach at most five files per message.')
        return
      }
      selected.forEach(validate)
      const activeSession = session.current
      const rows = selected.map((file) => ({
        key: uuid(),
        name: file.name ?? 'attachment',
        source: file,
        busy: true,
      }))
      update([...current.current, ...rows])
      selected.forEach((file, index) => void upload(file, rows[index].key, activeSession))
    } catch (reason) {
      if (isErrorWithCode(reason) && reason.code === errorCodes.OPERATION_CANCELED) return
      setError(failure(reason, 'Files could not be selected.'))
    }
  }

  async function remove(key: string) {
    const row = current.current.find((file) => file.key === key)
    if (!row || row.busy) return
    if (!row.saved) {
      update(current.current.filter((file) => file.key !== key))
      return
    }
    if (!token) {
      setError('Sign in again before removing this attachment.')
      return
    }
    patch(key, { busy: true, error: undefined })
    try {
      await request('/attachments/' + row.saved.id, token, { method: 'DELETE' })
      update(current.current.filter((file) => file.key !== key))
    } catch (reason) {
      patch(key, { busy: false, error: failure(reason, 'Attachment could not be removed.') })
    }
  }

  async function retry(key: string) {
    const row = current.current.find((file) => file.key === key)
    if (!row || row.busy) return
    if (row.saved) {
      await remove(key)
      return
    }
    setError(null)
    patch(key, { busy: true, error: undefined })
    await upload(row.source, key, session.current)
  }

  return {
    files,
    error,
    select,
    remove,
    retry,
    attachments: files.flatMap((file) => file.saved ? [file.saved] : []),
    blocked: files.some((file) => file.busy || !file.saved || !!file.error),
    clear: () => {
      update([])
      setError(null)
    },
  }
}
