import type { LinkingOptions } from '@react-navigation/native'
import type { RootStackParamList } from './types'

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['multitenant://'],
  config: {
    screens: {
      PasswordSetup: 'set-password',
      Channel: 'channel/:channelId',
      DirectMessage: 'dm/:userId',
    },
  },
}

export function conversationUrl(kind: 'channel' | 'dm', id: string) {
  return 'multitenant://' + kind + '/' + encodeURIComponent(id)
}
