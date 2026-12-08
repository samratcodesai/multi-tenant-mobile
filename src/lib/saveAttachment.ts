import { errorCodes, isErrorWithCode, saveDocuments } from '@react-native-documents/picker'
import files from 'react-native-blob-util'
import { API_URL } from '../config'
import { uuid } from './http'
import { attachmentSchema } from './schemas'
import type { Attachment } from './schemas'

/** Export only after an authenticated, complete download. The picker receives a local file, never a bearer token. */
export async function saveAttachment(file: Attachment, token: string, signal: AbortSignal): Promise<'saved' | 'cancelled'> {
  attachmentSchema.parse(file)
  if (signal.aborted) return 'cancelled'
  const directory = files.fs.dirs.CacheDir + '/export-' + uuid()
  const name = file.name.trim().replace(/[/\\:*?"<>|]/g, '_').replace(/^[.\s]+/, '') || 'attachment'
  const path = directory + '/' + name
  await files.fs.mkdir(directory)
  try {
    if (signal.aborted) return 'cancelled'
    const task = files.config({ path, timeout: 60000, followRedirect: false })
      .fetch('GET', API_URL + '/attachments/' + file.id, { Authorization: 'Bearer ' + token })
    const cancel = () => task.cancel()
    signal.addEventListener('abort', cancel, { once: true })
    const response = await task.finally(() => signal.removeEventListener('abort', cancel))
    if (signal.aborted) return 'cancelled'
    const { status } = response.info()
    if (status !== 200) throw new Error('Download failed (HTTP ' + status + ').')
    if (Number((await files.fs.stat(path)).size) !== file.size) throw new Error('Incomplete file download. Please retry.')
    if (signal.aborted) return 'cancelled'
    const [saved] = await saveDocuments({
      sourceUris: ['file://' + path.split('/').map(encodeURIComponent).join('/')], fileName: name, mimeType: file.mime, copy: true,
    })
    if (saved.error || !saved.uri) throw new Error(saved.error || 'The selected location could not save the file.')
    return 'saved'
  } catch (error) {
    if (signal.aborted || (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED)) return 'cancelled'
    throw error
  } finally {
    await files.fs.unlink(directory)
  }
}
