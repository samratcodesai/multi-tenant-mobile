import { createNavigationContainerRef } from '@react-navigation/native'
import type { PushTarget } from '../lib/push'
import { onSessionReset } from '../lib/session'
import type { RootStackParamList } from './types'

export const navigationRef = createNavigationContainerRef<RootStackParamList>()

let pending: PushTarget | null = null

onSessionReset(() => {
  pending = null
})

function go(target: PushTarget) {
  if (target.kind === 'activity') navigationRef.navigate('Main', { screen: 'Activity' })
  else if (target.kind === 'dm') navigationRef.navigate('DirectMessage', { userId: target.id })
  else if (target.kind === 'mention') navigationRef.navigate('Channel', { channelId: target.id })
  else if (target.kind === 'task') navigationRef.navigate('TaskDetail', { taskId: target.id })
  else navigationRef.navigate('Main', { screen: 'Meetings', params: { meetingId: target.id } })
}

/** Opens a tapped notification now, or as soon as the signed-in navigator is ready. */
export function openPushTarget(target: PushTarget) {
  if (navigationRef.isReady()) go(target)
  else pending = target
}

export function flushPendingNavigation() {
  if (!pending || !navigationRef.isReady()) return
  const target = pending
  pending = null
  go(target)
}
