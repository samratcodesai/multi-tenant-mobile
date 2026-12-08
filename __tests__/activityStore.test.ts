import { request } from '../src/lib/http'
import { useActivityStore } from '../src/stores/activityStore'
import type { ActivityItem } from '../src/stores/activityStore'
import { useAuthStore } from '../src/stores/authStore'
import { useUnreadStore } from '../src/stores/unreadStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)
const item: ActivityItem = {
  id: '00000000-0000-4000-8000-000000000001', sequence: '30',
  actorId: 'sender', actorName: 'Colleague', kind: 'dm', conversationId: 'partner', conversationName: '',
  messageId: 'message', preview: 'Hello', readAt: null, createdAt: '2026-12-07T10:00:00.000Z',
}
const page = { items: [item], unreadCount: 2, nextCursor: null, watermark: '30' }

function deferred() {
  let resolve!: (value: unknown) => void
  const promise = new Promise<unknown>((done) => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'fixture', user: { id: 'me', name: 'Me', email: 'me@example.test', orgId: 'org-a' } })
})
afterEach(() => useAuthStore.getState().logout())

test('filters and cursor pages use server data; a late response cannot replace the selected filter', async () => {
  const old = deferred()
  http.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ...page, nextCursor: '20' })
  const store = useActivityStore.getState()
  const first = store.load()
  await store.setFilters('unread', 'mention')
  old.resolve({ ...page, items: [], watermark: '1', unreadCount: 0 })
  await first
  expect(useActivityStore.getState()).toMatchObject({ items: [item], filter: 'unread', kind: 'mention', watermark: '30' })
  expect(http).toHaveBeenLastCalledWith('/activity?filter=unread&kind=mention', 'fixture')

  http.mockResolvedValueOnce({ ...page, items: [] })
  await store.next()
  expect(http).toHaveBeenLastCalledWith('/activity?filter=unread&kind=mention&before=20', 'fixture')
  expect(useActivityStore.getState().previous).toEqual([null])
  http.mockResolvedValueOnce(page)
  await store.back()
  expect(http).toHaveBeenLastCalledWith('/activity?filter=unread&kind=mention', 'fixture')
  expect(useActivityStore.getState().previous).toEqual([])
})

test('logout discards cached activity and responses arriving from a previous workspace', async () => {
  const inbox = deferred(), count = deferred()
  http.mockReturnValueOnce(inbox.promise).mockReturnValueOnce(count.promise)
  const store = useActivityStore.getState()
  const loading = store.load(), counting = store.refreshCount()
  useAuthStore.getState().logout()
  useAuthStore.setState({ token: 'another-session', user: { id: 'other', name: 'Other', email: 'other@example.test', orgId: 'org-b' } })
  inbox.resolve(page)
  count.resolve({ unreadCount: 6 })
  await Promise.all([loading, counting])
  expect(useActivityStore.getState()).toMatchObject({ items: [], unreadCount: 0, watermark: null, loading: false, loaded: false })
})

test('a later count response wins over the older count included with a page', async () => {
  const inbox = deferred()
  http.mockReturnValueOnce(inbox.promise).mockResolvedValueOnce({ unreadCount: 7 })
  const loading = useActivityStore.getState().load()
  await useActivityStore.getState().refreshCount()
  inbox.resolve(page)
  await loading
  expect(useActivityStore.getState()).toMatchObject({ items: [item], unreadCount: 7 })
})

test('mark all read uses the captured inbox watermark and preserves later unread arrivals', async () => {
  const store = useActivityStore.getState()
  store.setVisible(true)
  http.mockResolvedValueOnce(page)
  await store.load()
  const saving = deferred()
  http.mockReturnValueOnce(saving.promise)
  const action = store.markAllRead()
  const newer = { ...item, id: '00000000-0000-4000-8000-000000000002', sequence: '31' }
  http.mockResolvedValueOnce({ ...page, items: [newer], watermark: '31', unreadCount: 1 })
  await store.sync()
  expect(http).toHaveBeenCalledTimes(2)
  expect(http).toHaveBeenLastCalledWith('/activity/read-all', 'fixture', { method: 'PUT', body: { through: '30' } })
  saving.resolve({ ok: true })
  expect(await action).toEqual({ ok: true })
  expect(useActivityStore.getState()).toMatchObject({ items: [newer], unreadCount: 1, watermark: '31', saving: false })
})

test('individual reads update only activity, and failed writes remain retryable', async () => {
  useActivityStore.setState({ ...page, loaded: true })
  useUnreadStore.setState({ dms: { partner: 4 } })
  http.mockRejectedValueOnce(new Error('Server unavailable'))
  const store = useActivityStore.getState()
  expect(await store.markRead(item.id)).toEqual({ ok: false, message: 'Server unavailable' })
  expect(useActivityStore.getState()).toMatchObject({ items: [item], saving: false, actionError: 'Server unavailable' })
  http.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ unreadCount: 1 })
  expect(await store.markRead(item.id)).toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(2, '/activity/' + item.id + '/read', 'fixture', { method: 'PUT' })
  expect(useActivityStore.getState().items[0].readAt).not.toBeNull()
  expect(useUnreadStore.getState().dms).toEqual({ partner: 4 })
})

test('background sync fetches only the badge; visible sync loads the selected inbox', async () => {
  const store = useActivityStore.getState()
  http.mockResolvedValueOnce({ unreadCount: 2 })
  await store.sync()
  expect(http).toHaveBeenLastCalledWith('/activity/unread-count', 'fixture')
  store.setVisible(true)
  http.mockResolvedValueOnce(page)
  await store.sync()
  expect(http).toHaveBeenLastCalledWith('/activity?filter=all', 'fixture')
  http.mockResolvedValueOnce({ unreadCount: -1 })
  store.setVisible(false)
  await store.sync()
  expect(useActivityStore.getState()).toMatchObject({ unreadCount: 2, countError: 'Activity notifications could not be synced.' })
})
