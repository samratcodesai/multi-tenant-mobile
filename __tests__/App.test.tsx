import React from 'react'
import ReactTestRenderer from 'react-test-renderer'
import App from '../App'
import { request } from '../src/lib/http'
import { useRealtime } from '../src/hooks/useRealtime'
import { useAuthStore } from '../src/stores/authStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
jest.mock('../src/hooks/useRealtime', () => ({ useRealtime: jest.fn() }))

afterEach(() => useAuthStore.getState().logout())

test('shows the sign-in screen when nobody is signed in', async () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<App />)
  })
  expect(renderer!.root.findAllByProps({ children: 'Sign in to your workspace' }).length).toBeGreaterThan(0)
  await ReactTestRenderer.act(async () => renderer!.unmount())
})

test('platform admins get the admin console without joining workspace realtime', async () => {
  jest.mocked(request).mockResolvedValue([])
  useAuthStore.setState({
    token: 'admin-token',
    user: { id: 'admin', name: 'Admin', email: 'admin@example.test', orgId: null, role: 'super_admin' },
  })
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<App />)
  })
  expect(renderer!.root.findAllByProps({ children: 'Platform Admin' }).length).toBeGreaterThan(0)
  expect(request).toHaveBeenCalledWith('/super-admin/organizations', 'admin-token')
  expect(useRealtime).not.toHaveBeenCalled()
  await ReactTestRenderer.act(async () => renderer!.unmount())
})
