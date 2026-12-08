import { getStateFromPath } from '@react-navigation/native'
import { conversationUrl, linking } from '../src/navigation/linking'

test.each([
  ['channel/work-channel', 'Channel', { channelId: 'work-channel' }],
  ['dm/member-42', 'DirectMessage', { userId: 'member-42' }],
])('maps %s to the correct conversation route', (path, name, params) => {
  const state = getStateFromPath(path, linking.config)
  expect(state?.routes[0]).toMatchObject({ name, params })
})

test('creates encoded app links for channel and DM conversations', () => {
  expect(conversationUrl('channel', 'channel/with space')).toBe('multitenant://channel/channel%2Fwith%20space')
  expect(conversationUrl('dm', 'member-42')).toBe('multitenant://dm/member-42')
})
