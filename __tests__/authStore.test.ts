import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const session = {
  token: 'access-token',
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Taylor Member',
    email: 'taylor@example.test',
    orgId: 'org-a',
    role: 'member' as const,
  },
}

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: null, user: null, hydrated: true, savingAccount: false })
})

afterEach(() => useAuthStore.getState().logout())

test('allows platform admin credentials to establish a mobile session', async () => {
  const platformSession = {
    token: 'platform-access-token',
    user: {
      id: '00000000-0000-4000-8000-000000000009',
      name: 'Platform Admin',
      email: 'platform@example.test',
      orgId: null,
      role: 'super_admin' as const,
    },
  }
  http.mockResolvedValueOnce(platformSession)
  expect(await useAuthStore.getState().login(' PLATFORM@EXAMPLE.TEST ', 'password'))
    .toEqual({ ok: true })
  expect(http).toHaveBeenCalledWith('/auth/login', null, {
    method: 'POST',
    body: { email: 'platform@example.test', password: 'password' },
  })
  expect(useAuthStore.getState()).toMatchObject({ token: platformSession.token, user: platformSession.user })
})

test('keeps rejecting non-platform accounts without an organization', async () => {
  http.mockResolvedValueOnce({
    ...session,
    user: { ...session.user, orgId: null },
  })
  expect(await useAuthStore.getState().login('user@example.test', 'password'))
    .toEqual({ ok: false, message: 'This account is not associated with an organization.' })
  expect(useAuthStore.getState().token).toBeNull()
})

test('exchanges the invitation and password for a mobile session without sending an access token', async () => {
  http.mockResolvedValueOnce(session)
  expect(await useAuthStore.getState().setPassword('setup-token', 'chosen-password'))
    .toEqual({ ok: true })
  expect(http).toHaveBeenCalledWith('/auth/set-password', null, {
    method: 'POST',
    body: { token: 'setup-token', password: 'chosen-password' },
  })
  expect(useAuthStore.getState()).toMatchObject({ token: 'access-token', user: session.user })
})

test('rejects invalid token and password input before contacting the server', async () => {
  expect(await useAuthStore.getState().setPassword('', 'short')).toMatchObject({ ok: false })
  expect(await useAuthStore.getState().setPassword('setup-token', 'short')).toMatchObject({ ok: false })
  expect(await useAuthStore.getState().setPassword('x'.repeat(4097), 'long-enough')).toMatchObject({ ok: false })
  expect(http).not.toHaveBeenCalled()
})

test('does not replace the current session when activation fails', async () => {
  useAuthStore.setState({ token: 'existing-access-token', user: { ...session.user, id: 'other-user' } })
  http.mockRejectedValueOnce(new Error('Invalid or expired password setup token'))
  expect(await useAuthStore.getState().setPassword('expired-token', 'chosen-password'))
    .toEqual({ ok: false, message: 'Invalid or expired password setup token' })
  expect(useAuthStore.getState().token).toBe('existing-access-token')
})

test('ignores a late activation response after sign-out', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const activation = useAuthStore.getState().setPassword('setup-token', 'chosen-password')
  useAuthStore.getState().logout()
  finish(session)
  expect(await activation).toMatchObject({ ok: false })
  expect(useAuthStore.getState()).toMatchObject({ token: null, user: null })
})

test('does not establish unsupported platform-admin sessions from mobile', async () => {
  http.mockResolvedValueOnce({
    ...session,
    user: { ...session.user, role: 'super_admin', orgId: null },
  })
  expect(await useAuthStore.getState().setPassword('setup-token', 'chosen-password'))
    .toMatchObject({ ok: false, message: expect.stringContaining('not supported in the mobile app') })
  expect(useAuthStore.getState().token).toBeNull()
})
