import React from 'react'
import ReactTestRenderer from 'react-test-renderer'
import App from '../App'

test('shows the sign-in screen when nobody is signed in', async () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<App />)
  })
  expect(renderer!.root.findAllByProps({ children: 'Sign in to your workspace' }).length).toBeGreaterThan(0)
  await ReactTestRenderer.act(async () => renderer!.unmount())
})
