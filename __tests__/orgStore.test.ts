import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useOrgStore } from '../src/stores/orgStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const user = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Owner',
  email: 'owner@example.test',
  orgId: 'org-a',
  role: 'owner' as const,
}
const org = { id: 'org-a', name: 'Old workspace', logoUrl: null }

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'fixture', user })
  useOrgStore.setState({ org, loading: false, saving: false, error: null })
})
afterEach(() => useAuthStore.getState().logout())

test('updates the organization name with the owner-authenticated multipart endpoint', async () => {
  http.mockResolvedValueOnce({ ...org, name: 'New workspace' })
  expect(await useOrgStore.getState().updateOrg({ name: '  New workspace  ' })).toEqual({ ok: true })
  expect(http).toHaveBeenCalledWith('/orgs/me', 'fixture', {
    method: 'PATCH',
    form: expect.anything(),
    timeoutMs: 90000,
  })
  expect(useOrgStore.getState().org).toEqual({ ...org, name: 'New workspace' })
})

test('validates owner access and logo constraints before sending requests', async () => {
  useAuthStore.setState({ user: { ...user, role: 'member' } })
  expect(await useOrgStore.getState().updateOrg({ name: 'Another workspace' })).toMatchObject({ ok: false })
  useAuthStore.setState({ user })
  expect(await useOrgStore.getState().updateOrg({ name: 'x' })).toMatchObject({ ok: false })
  expect(await useOrgStore.getState().updateOrg({
    logo: { uri: 'file:///logo.gif', name: 'logo.gif', type: 'image/gif', size: 100 },
  })).toMatchObject({ ok: false })
  expect(await useOrgStore.getState().updateOrg({
    logo: { uri: 'file:///large.png', name: 'large.png', type: 'image/png', size: 2 * 1024 * 1024 + 1 },
  })).toMatchObject({ ok: false })
  expect(http).not.toHaveBeenCalled()
})

test('uploads a valid logo or removes the current logo through the same endpoint', async () => {
  const logo = { uri: 'file:///logo.webp', name: 'logo.webp', type: 'image/webp', size: 1024 }
  http.mockResolvedValueOnce({ ...org, logoUrl: '/identity-images/00000000-0000-4000-8000-000000000002' })
  expect(await useOrgStore.getState().updateOrg({ logo })).toEqual({ ok: true })
  expect(http).toHaveBeenLastCalledWith('/orgs/me', 'fixture', {
    method: 'PATCH',
    form: expect.anything(),
    timeoutMs: 90000,
  })

  http.mockResolvedValueOnce({ ...org, logoUrl: null })
  expect(await useOrgStore.getState().updateOrg({ removeLogo: true })).toEqual({ ok: true })
  expect(useOrgStore.getState().org?.logoUrl).toBeNull()
})

test('does not apply an update response after sign-out', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const update = useOrgStore.getState().updateOrg({ name: 'New workspace' })
  useAuthStore.getState().logout()
  finish({ ...org, name: 'New workspace' })
  expect(await update).toMatchObject({ ok: false })
  expect(useOrgStore.getState()).toMatchObject({ org: null, saving: false })
})
