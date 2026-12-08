import { parseSetupToken } from '../src/lib/setupToken'

test('accepts a raw invitation token', () => {
  expect(parseSetupToken('  setup-token  ')).toBe('setup-token')
})

test('extracts and decodes the token from the existing web invite URL', () => {
  expect(parseSetupToken('https://multi-users.netlify.app/set-password?token=setup%2Btoken%3D'))
    .toBe('setup+token=')
})

test('rejects malformed, empty, and oversized invitation values', () => {
  expect(parseSetupToken('https://multi-users.netlify.app/set-password')).toBeNull()
  expect(parseSetupToken('https://example.test/set-password?token=%E0%A4%A')).toBeNull()
  expect(parseSetupToken('x'.repeat(4097))).toBeNull()
})
