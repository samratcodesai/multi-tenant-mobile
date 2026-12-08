import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useWorkspaceMembersStore } from '../src/stores/workspaceMembersStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const owner = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Owner',
  email: 'owner@example.test',
  orgId: 'private-workspace-id',
  role: 'owner' as const,
}
const ownMember = {
  id: owner.id,
  name: owner.name,
  email: owner.email,
  role: 'owner' as const,
  tag: null,
  isActive: true,
  removedAt: null,
}
const member = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Taylor Member',
  email: 'taylor@example.test',
  role: 'member' as const,
  tag: null,
  isActive: true,
  removedAt: null,
}

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'fixture', user: owner })
  useWorkspaceMembersStore.setState({ members: [], loading: false, saving: false, error: null, actionError: null })
})
afterEach(() => useAuthStore.getState().logout())

test('loads workspace members through a JWT-scoped endpoint without sending orgId', async () => {
  http.mockResolvedValueOnce([ownMember, member])
  await useWorkspaceMembersStore.getState().load()
  expect(http).toHaveBeenCalledWith('/me/organization-members', 'fixture')
  expect(JSON.stringify(http.mock.calls)).not.toContain(owner.orgId)
  expect(useWorkspaceMembersStore.getState().members).toEqual([ownMember, member])
})

test('invites a member and returns the one-time setup token', async () => {
  http.mockResolvedValueOnce({ setupToken: 'setup-token' })
  expect(await useWorkspaceMembersStore.getState().invite({
    name: ' New Teammate ',
    email: 'NEW@EXAMPLE.TEST',
    role: 'member',
    tag: 'Engineering',
  })).toEqual({ ok: true, setupToken: 'setup-token' })
  expect(http).toHaveBeenCalledWith('/me/organization-members', 'fixture', {
    method: 'POST',
    body: { name: 'New Teammate', email: 'new@example.test', role: 'member', tag: 'Engineering' },
  })
})

test('admins cannot grant owner access or edit owner accounts', async () => {
  useAuthStore.setState({ user: { ...owner, role: 'admin' } })
  expect(await useWorkspaceMembersStore.getState().invite({ name: 'Admin', email: 'admin@example.test', role: 'owner' }))
    .toMatchObject({ ok: false })
  useWorkspaceMembersStore.setState({ members: [ownMember] })
  expect(await useWorkspaceMembersStore.getState().edit(owner.id, { name: 'Changed Owner' })).toMatchObject({ ok: false })
  expect(http).not.toHaveBeenCalled()
})

test('prevents demoting the last active owner', async () => {
  useWorkspaceMembersStore.setState({ members: [ownMember] })
  expect(await useWorkspaceMembersStore.getState().edit(owner.id, { role: 'member' })).toMatchObject({ ok: false })
  expect(http).not.toHaveBeenCalled()
})

test('edits member details and exposes replacement setup links returned by the API', async () => {
  useWorkspaceMembersStore.setState({ members: [ownMember, { ...member, isActive: false }] })
  http.mockResolvedValueOnce({
    member: { ...member, isActive: false, email: 'new@example.test' },
    setupToken: 'replacement-token',
  })
  expect(await useWorkspaceMembersStore.getState().edit(member.id, { email: 'new@example.test' }))
    .toEqual({ ok: true, setupToken: 'replacement-token' })
  expect(http).toHaveBeenCalledWith('/me/organization-members/' + member.id, 'fixture', {
    method: 'PATCH',
    body: { email: 'new@example.test' },
  })
})

test('prevents self-removal and refreshes the list after successful removal', async () => {
  useWorkspaceMembersStore.setState({ members: [ownMember, member] })
  expect(await useWorkspaceMembersStore.getState().remove(owner.id)).toMatchObject({ ok: false })
  http.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce([ownMember])
  expect(await useWorkspaceMembersStore.getState().remove(member.id)).toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(1, '/me/organization-members/' + member.id, 'fixture', { method: 'DELETE' })
  expect(http).toHaveBeenNthCalledWith(2, '/me/organization-members', 'fixture')
  expect(useWorkspaceMembersStore.getState().members).toEqual([ownMember])
})

test('discards a late member list after sign-out', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const loading = useWorkspaceMembersStore.getState().load()
  useAuthStore.getState().logout()
  finish([ownMember, member])
  await loading
  expect(useWorkspaceMembersStore.getState()).toMatchObject({ members: [], loading: false })
})
