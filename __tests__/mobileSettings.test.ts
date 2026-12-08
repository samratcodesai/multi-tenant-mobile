import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useGroupsStore } from '../src/stores/groupsStore'
import { useStatusStore } from '../src/stores/statusStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)
const me = { id: '00000000-0000-4000-8000-000000000001', orgId: 'org-a', name: 'Owner', email: 'owner@example.test', role: 'owner' as const }
const group = { id: '00000000-0000-4000-8000-000000000002', name: 'Team', revision: 1, createdAt: '', sinceSequence: '0' }

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'fixture', user: me })
})
afterEach(() => { useAuthStore.getState().logout(); jest.useRealTimers() })

test('only an owner may rename, and the returned session cannot switch workspaces', async () => {
  const { changeAccount } = useAuthStore.getState()
  useAuthStore.setState({ user: { ...me, role: 'member' } })
  expect((await changeAccount({ kind: 'name', name: 'New name' })).ok).toBe(false)
  expect(http).not.toHaveBeenCalled()
  useAuthStore.setState({ user: me })
  http.mockResolvedValueOnce({ token: 'other', user: { ...me, orgId: 'org-b' } })
  expect((await changeAccount({ kind: 'name', name: 'New name' })).ok).toBe(false)
  expect(useAuthStore.getState().token).toBe('fixture')
  http.mockResolvedValueOnce({ token: 'updated', user: { ...me, name: 'New name' } })
  expect(await changeAccount({ kind: 'name', name: ' New name ' })).toEqual({ ok: true })
  expect(http).toHaveBeenLastCalledWith('/users/me', 'fixture', { method: 'PATCH', body: { name: 'New name' } })
  expect(useAuthStore.getState()).toMatchObject({ token: 'updated', user: { name: 'New name' }, savingAccount: false })
})

test('a late successful deletion cannot sign out a subsequent session', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const action = useAuthStore.getState().changeAccount({ kind: 'delete' })
  useAuthStore.getState().logout()
  useAuthStore.setState({ token: 'other', user: { ...me, id: 'other-user' } })
  finish({ success: true })
  expect((await action).ok).toBe(false)
  expect(useAuthStore.getState().token).toBe('other')
})

test('status changes are partial; the private status and message expiry stay in sync', async () => {
  jest.useFakeTimers()
  const expiresAt = new Date(Date.now() + 1000).toISOString()
  const { receive, save } = useStatusStore.getState()
  receive({ status: 'appear_offline', choice: 'appear_offline', message: null, expiresAt: null })
  http.mockResolvedValue({ status: 'appear_offline', message: 'Lunch', expiresAt })
  expect(await save({ message: 'Lunch', expiresAt })).toEqual({ ok: true })
  expect(http).toHaveBeenCalledWith('/users/me/status', 'fixture', { method: 'PATCH', body: { message: 'Lunch', expiresAt } })
  expect(useStatusStore.getState().own?.message).toBe('Lunch')
  jest.advanceTimersByTime(1001)
  expect(useStatusStore.getState().own).toMatchObject({ choice: 'appear_offline', message: null, expiresAt: null })
})

test('leaving a group discards private data and ignores pages fetched before leaving', async () => {
  useGroupsStore.setState({ groups: [{ ...group, unreadCount: 0 }], details: { [group.id]: { ...group, members: [] } }, byGroup: { [group.id]: [] } })
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const older = useGroupsStore.getState().fetchLatest(group.id)
  http.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce([])
  expect(await useGroupsStore.getState().changeMembers(group.id, [], me.id)).toEqual({ ok: true })
  finish({ items: [], nextCursor: null })
  await older
  expect(useGroupsStore.getState()).toMatchObject({ groups: [], details: {}, byGroup: {}, pages: {} })
  expect(useGroupsStore.getState().byGroup[group.id]).toBeUndefined()
  expect(useGroupsStore.getState().pages[group.id]).toBeUndefined()
  expect(useGroupsStore.getState().details[group.id]).toBeUndefined()
  expect(http).not.toHaveBeenCalledWith('/groups/' + group.id, 'fixture')
})

test('a roster refresh cannot hide a member-list failure; retry loads the current membership', async () => {
  const summary = { ...group, unreadCount: 0 }
  useGroupsStore.setState({ groups: [summary] })
  http.mockRejectedValueOnce(new Error('Group members unavailable')).mockResolvedValueOnce([summary])
  const { load, detail } = useGroupsStore.getState()
  await Promise.all([detail(group.id), load()])
  expect(useGroupsStore.getState().detailErrors[group.id]).toBe('Group members unavailable')
  const members = [{ id: me.id, name: me.name, joinedAt: '2026-01-01T00:00:00.000Z' }]
  http.mockResolvedValueOnce({ ...group, members })
  await detail(group.id)
  expect(useGroupsStore.getState().details[group.id].members).toEqual(members)
  expect(useGroupsStore.getState().detailErrors[group.id]).toBeUndefined()
})
