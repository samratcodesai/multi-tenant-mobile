import { saveDocuments } from '@react-native-documents/picker'
import { saveAttachment } from '../src/lib/saveAttachment'
import { API_URL } from '../src/config'

const mockFetch = jest.fn()
const { fs: mockFs, config: mockConfig } = jest.requireMock<{
  default: { fs: { mkdir: jest.Mock; stat: jest.Mock; unlink: jest.Mock }; config: jest.Mock }
}>('react-native-blob-util').default
const file = { id: '00000000-0000-4000-8000-000000000001', name: '../notes #1.pdf', mime: 'application/pdf', size: 12 }
const save = jest.mocked(saveDocuments)
beforeEach(() => {
  jest.resetAllMocks()
  mockConfig.mockReturnValue({ fetch: mockFetch })
  mockFs.stat.mockResolvedValue({ size: '12' })
  mockFetch.mockResolvedValue({ info: () => ({ status: 200 }) })
})

test('exports a complete authenticated download with a safe local URI, then cleans the temporary directory', async () => {
  save.mockResolvedValueOnce([{ uri: 'content://documents/saved', name: 'notes.pdf', error: null }])
  await expect(saveAttachment(file, 'fixture', new AbortController().signal)).resolves.toBe('saved')
  expect(mockFetch).toHaveBeenCalledWith('GET', API_URL + '/attachments/' + file.id, { Authorization: 'Bearer fixture' })
  const directory = mockFs.mkdir.mock.calls[0][0]
  expect(mockConfig).toHaveBeenCalledWith(expect.objectContaining({ path: directory + '/_notes #1.pdf', followRedirect: false }))
  expect(save).toHaveBeenCalledWith({ sourceUris: ['file://' + directory + '/_notes%20%231.pdf'], fileName: '_notes #1.pdf', mimeType: file.mime, copy: true })
  expect(mockFs.unlink).toHaveBeenCalledWith(directory)
})

test.each([[403, 12], [200, 8]])('does not export an unauthorized or partial response (%i, %i bytes)', async (status, size) => {
  mockFetch.mockResolvedValueOnce({ info: () => ({ status }) })
  mockFs.stat.mockResolvedValueOnce({ size })
  await expect(saveAttachment(file, 'fixture', new AbortController().signal)).rejects.toThrow()
  expect(save).not.toHaveBeenCalled()
  expect(mockFs.unlink).toHaveBeenCalledWith(mockFs.mkdir.mock.calls[0][0])
})

test('cancelling the system file dialog is not a successful export', async () => {
  save.mockRejectedValueOnce(Object.assign(new Error('Cancelled'), { code: 'OPERATION_CANCELED' }))
  await expect(saveAttachment(file, 'fixture', new AbortController().signal)).resolves.toBe('cancelled')
  expect(mockFs.unlink).toHaveBeenCalledWith(mockFs.mkdir.mock.calls[0][0])
})

test('ending a session during a download cancels the transfer without opening the picker', async () => {
  const controller = new AbortController()
  let started!: () => void
  const downloading = new Promise<void>((resolve) => { started = resolve })
  let cancel!: () => void
  const task = new Promise<never>((_, reject) => { cancel = () => reject(new Error('Transfer stopped')) })
  mockFetch.mockImplementationOnce(() => { started(); return Object.assign(task, { cancel }) })
  const result = saveAttachment(file, 'fixture', controller.signal)
  await downloading
  controller.abort()
  await expect(result).resolves.toBe('cancelled')
  expect(save).not.toHaveBeenCalled()
  expect(mockFs.unlink).toHaveBeenCalledWith(mockFs.mkdir.mock.calls[0][0])
})
