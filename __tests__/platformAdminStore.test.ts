import { HttpError, request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { usePlatformAdminStore } from '../src/stores/platformAdminStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const admin = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Platform Admin',
  email: 'platform@example.test',
  orgId: null,
  role: 'super_admin' as const,
}
const organization = {
  id: 'organization-id',
  name: 'Acme',
  createdAt: '2026-01-02T03:04:05.000Z',
}
const owner = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Organization Owner',
  email: 'owner@example.test',
  avatarUrl: null,
  role: 'owner' as const,
  tag: null,
  isActive: true,
  removedAt: null,
}
const member = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Workspace Member',
  email: 'member@example.test',
  avatarUrl: null,
  role: 'member' as const,
  tag: null,
  isActive: true,
  removedAt: null,
}

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'platform-token', user: admin })
  usePlatformAdminStore.getState().reset()
})

afterEach(() => useAuthStore.getState().logout())

test('lists and creates organizations through platform-admin endpoints', async () => {
  http.mockResolvedValueOnce([{ ...organization, memberCount: 2 }])
  await usePlatformAdminStore.getState().load('platform-token')
  expect(http).toHaveBeenNthCalledWith(1, '/super-admin/organizations', 'platform-token')
  expect(usePlatformAdminStore.getState().organizations).toEqual([{ ...organization, memberCount: 2 }])

  http.mockResolvedValueOnce({ organization, setupToken: 'owner-setup-token' })
  expect(await usePlatformAdminStore.getState().createOrganization('platform-token', ' New Org ', 'OWNER@EXAMPLE.TEST', ' New Owner '))
    .toEqual({ ok: true, setupToken: 'owner-setup-token' })
  expect(http).toHaveBeenNthCalledWith(2, '/super-admin/organizations', 'platform-token', {
    method: 'POST',
    body: { name: 'New Org', principalEmail: 'owner@example.test', ownerName: 'New Owner' },
  })
})

test('loads account-only organization detail and renames the organization', async () => {
  http.mockResolvedValueOnce({ organization, members: [owner, member] })
  await usePlatformAdminStore.getState().loadOrganization('platform-token', organization.id)
  expect(http).toHaveBeenCalledWith('/super-admin/organizations/organization-id', 'platform-token')
  expect(usePlatformAdminStore.getState().detail?.members).toEqual([owner, member])
  expect(JSON.stringify(http.mock.calls)).not.toMatch(/messages|direct-messages|files|tasks/i)

  http.mockResolvedValueOnce({ id: organization.id, name: 'Renamed' })
  expect(await usePlatformAdminStore.getState().renameOrganization('platform-token', organization.id, ' Renamed '))
    .toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(2, '/super-admin/organizations/organization-id', 'platform-token', {
    method: 'PATCH',
    body: { name: 'Renamed' },
  })
  expect(usePlatformAdminStore.getState().detail?.organization.name).toBe('Renamed')
})

test('edits members, changes admin access and returns replacement setup links', async () => {
  usePlatformAdminStore.setState({ detail: { organization, members: [owner, member] } })
  http.mockResolvedValueOnce({ member: { ...member, name: 'Updated Member', tag: 'Engineering' } })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, member.id, {
    name: 'Updated Member',
    tag: 'Engineering',
  })).toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(1, '/super-admin/organizations/organization-id/members/' + member.id, 'platform-token', {
    method: 'PATCH',
    body: { name: 'Updated Member', tag: 'Engineering' },
  })

  http.mockResolvedValueOnce({ member: { ...member, role: 'owner' } })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, member.id, { role: 'owner' }))
    .toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(2, '/super-admin/organizations/organization-id/members/' + member.id, 'platform-token', {
    method: 'PATCH',
    body: { role: 'owner' },
  })

  const deactivated = { ...member, role: 'owner' as const, isActive: false, removedAt: '2026-03-01T00:00:00.000Z' }
  http.mockResolvedValueOnce({ member: deactivated })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, member.id, { isActive: false }))
    .toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(3, '/super-admin/organizations/organization-id/members/' + member.id, 'platform-token', {
    method: 'PATCH',
    body: { isActive: false },
  })

  http.mockResolvedValueOnce({ member: { ...deactivated, isActive: false, removedAt: null }, setupToken: 'reactivation-token' })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, member.id, { isActive: true }))
    .toEqual({ ok: true, setupToken: 'reactivation-token' })
  expect(http).toHaveBeenNthCalledWith(4, '/super-admin/organizations/organization-id/members/' + member.id, 'platform-token', {
    method: 'PATCH',
    body: { isActive: true },
  })

  const pending = { ...member, isActive: false }
  usePlatformAdminStore.setState({ detail: { organization, members: [owner, pending] } })
  http.mockResolvedValueOnce({ setupToken: 'replacement-setup-token' })
  expect(await usePlatformAdminStore.getState().replaceSetupLink('platform-token', organization.id, member.id))
    .toEqual({ ok: true, setupToken: 'replacement-setup-token' })
  expect(http).toHaveBeenNthCalledWith(5, '/super-admin/organizations/organization-id/members/' + member.id + '/setup-link', 'platform-token', {
    method: 'POST',
  })
})

test('blocks self-editing and removal of the final active owner before making requests', async () => {
  const self = { ...owner, id: admin.id, role: 'owner' as const }
  usePlatformAdminStore.setState({ detail: { organization, members: [self] } })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, admin.id, { name: 'Changed' }))
    .toMatchObject({ ok: false, message: 'You cannot change your own account here.' })
  usePlatformAdminStore.setState({ detail: { organization, members: [owner] } })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, owner.id, { isActive: false }))
    .toMatchObject({ ok: false, message: 'An organization must keep at least one active admin.' })
  expect(await usePlatformAdminStore.getState().updateMember('platform-token', organization.id, owner.id, { role: 'member' }))
    .toMatchObject({ ok: false, message: 'An organization must keep at least one active admin.' })
  expect(http).not.toHaveBeenCalled()
})

test('rejects non-platform sessions and ignores results that arrive after logout', async () => {
  useAuthStore.setState({ user: { ...admin, role: 'member', orgId: 'org-a' } })
  await usePlatformAdminStore.getState().load('platform-token')
  expect(http).not.toHaveBeenCalled()
  expect(usePlatformAdminStore.getState().needsLogin).toBe(true)

  useAuthStore.setState({ token: 'platform-token', user: admin })
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const loading = usePlatformAdminStore.getState().load('platform-token')
  useAuthStore.getState().logout()
  finish([{ ...organization, memberCount: 2 }])
  await loading
  expect(usePlatformAdminStore.getState()).toMatchObject({ organizations: [], loading: false })
})

test('clears privileged data and requests a fresh sign-in when the server rejects the role', async () => {
  usePlatformAdminStore.setState({
    organizations: [{ ...organization, memberCount: 2 }],
    detail: { organization, members: [owner] },
  })
  http.mockRejectedValueOnce(new HttpError(403, 'Platform admin access is required.'))
  await usePlatformAdminStore.getState().load('platform-token')
  expect(usePlatformAdminStore.getState()).toMatchObject({
    organizations: [],
    detail: null,
    needsLogin: true,
    error: null,
  })
})
