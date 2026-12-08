import { HttpError, request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useMessageSearchStore } from '../src/stores/messageSearchStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const channelId = '00000000-0000-4000-8000-000000000001'
const messageId = '00000000-0000-4000-8000-000000000002'
const message = (id = messageId, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'channel',
  conversationId: channelId,
  conversationName: 'planning',
  senderName: 'Taylor',
  content: 'Review the budget before launch.',
  createdAt: '2026-12-01T10:00:00.000Z',
  revision: 1,
  deletedAt: null,
  parentMessageId: null,
  ...extra,
})

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({
    token: 'search-session',
    user: { id: 'user-id', name: 'Taylor', email: 'taylor@example.test', orgId: 'org-a', role: 'member' },
  })
  useMessageSearchStore.getState().reset()
})

afterEach(() => useAuthStore.getState().logout())

test('searches and pages the authenticated server message results without duplicates', async () => {
  useMessageSearchStore.getState().setQuery(' budget ')
  http.mockResolvedValueOnce({ items: [message()], nextCursor: 'older-page' })
  await useMessageSearchStore.getState().search('search-session')
  expect(http).toHaveBeenNthCalledWith(1, '/search?q=budget', 'search-session', { signal: expect.any(AbortSignal) })

  http.mockResolvedValueOnce({ items: [message(), message('00000000-0000-4000-8000-000000000003')], nextCursor: null })
  await useMessageSearchStore.getState().search('search-session', true)
  expect(http).toHaveBeenNthCalledWith(2, '/search?q=budget&cursor=older-page', 'search-session', { signal: expect.any(AbortSignal) })
  expect(useMessageSearchStore.getState().items).toHaveLength(2)
  expect(useMessageSearchStore.getState().nextCursor).toBeNull()
})

test('loads surrounding context and rejects context for a different conversation', async () => {
  useMessageSearchStore.getState().setQuery('budget')
  http.mockResolvedValueOnce({ targetId: messageId, items: [message()] })
  await useMessageSearchStore.getState().loadContext({ kind: 'channel', conversationId: channelId, id: messageId }, 'search-session')
  expect(http).toHaveBeenCalledWith(
    '/search/context?kind=channel&conversationId=' + channelId + '&messageId=' + messageId,
    'search-session',
    { signal: expect.any(AbortSignal) },
  )
  expect(useMessageSearchStore.getState()).toMatchObject({ contextLoading: false, contextError: null, context: { targetId: messageId } })

  http.mockResolvedValueOnce({ targetId: messageId, items: [message(messageId, { conversationId: '00000000-0000-4000-8000-000000000004' })] })
  await useMessageSearchStore.getState().loadContext({ kind: 'channel', conversationId: channelId, id: messageId }, 'search-session')
  expect(useMessageSearchStore.getState()).toMatchObject({ context: null, contextLoading: false })
  expect(useMessageSearchStore.getState().contextError).toBe('Invalid message context.')
})

test('reports deleted messages as unavailable and clears cached results on logout', async () => {
  useMessageSearchStore.getState().setQuery('budget')
  http.mockRejectedValueOnce(new HttpError(404, 'Not found'))
  await useMessageSearchStore.getState().loadContext({ kind: 'channel', conversationId: channelId, id: messageId }, 'search-session')
  expect(useMessageSearchStore.getState().contextError).toBe('This message is no longer available in this conversation.')

  useMessageSearchStore.getState().setQuery('budget')
  http.mockResolvedValueOnce({ items: [message()], nextCursor: null })
  await useMessageSearchStore.getState().search('search-session')
  useAuthStore.getState().logout()
  expect(useMessageSearchStore.getState()).toMatchObject({ query: '', items: [], context: null, loading: false })
})
