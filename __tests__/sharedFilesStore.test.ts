import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useSharedFilesStore } from '../src/stores/sharedFilesStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const file = (id = '00000000-0000-4000-8000-000000000001') => ({
  id,
  name: 'roadmap.pdf',
  mime: 'application/pdf',
  size: 1024,
  kind: 'channel',
  messageId: '00000000-0000-4000-8000-000000000002',
  conversationId: '00000000-0000-4000-8000-000000000003',
  conversationName: 'planning',
  sharedBy: 'Taylor',
  sharedAt: '2026-12-01T10:00:00.000Z',
  parentMessageId: null,
})

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'files-session', user: null })
  useSharedFilesStore.getState().reset()
})

afterEach(() => useAuthStore.getState().logout())

test('loads channel-only file pages with the active filters and deduplicates results', async () => {
  useSharedFilesStore.getState().setFilters({ query: ' roadmap ', type: 'document' })
  http.mockResolvedValueOnce({ items: [file()], nextCursor: 'older-page' })
  await useSharedFilesStore.getState().load('files-session')
  expect(http).toHaveBeenCalledWith('/attachments?q=roadmap&scope=channel&type=document', 'files-session', {
    signal: expect.any(AbortSignal),
  })

  http.mockResolvedValueOnce({ items: [file(), file('00000000-0000-4000-8000-000000000004')], nextCursor: null })
  await useSharedFilesStore.getState().load('files-session', true)
  expect(http.mock.calls[1][0]).toBe('/attachments?q=roadmap&scope=channel&type=document&cursor=older-page')
  expect(useSharedFilesStore.getState().items).toHaveLength(2)
  expect(useSharedFilesStore.getState().loaded).toBe(true)
})

test('rejects private or malformed metadata and surfaces the load error', async () => {
  const privateFile = { ...file(), kind: 'dm' }
  http.mockResolvedValueOnce({ items: [privateFile], nextCursor: null })
  await useSharedFilesStore.getState().load('files-session')
  expect(useSharedFilesStore.getState()).toMatchObject({ items: [], loaded: false, loading: false })
  expect(useSharedFilesStore.getState().error).toBe('Shared files could not be loaded. Please retry.')
})

test('discards an in-flight file page after its store is reset', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const pending = useSharedFilesStore.getState().load('files-session')
  useSharedFilesStore.getState().reset()
  finish({ items: [file()], nextCursor: null })
  await pending
  expect(useSharedFilesStore.getState()).toMatchObject({ items: [], loaded: false, loading: false, error: null })
})
