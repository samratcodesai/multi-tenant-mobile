import { useEffect } from 'react'
import { setPushSessionToken, startPush } from '../lib/push'
import { openPushTarget } from '../navigation/navigationRef'
import { useAuthStore } from '../stores/authStore'

/** Workspace members only: platform admins have no workspace activity to be notified about. */
export function usePushNotifications() {
  const token = useAuthStore((state) => state.token)
  const userId = useAuthStore((state) => state.user?.id)
  useEffect(() => {
    setPushSessionToken(token)
  }, [token])
  useEffect(() => (userId ? startPush(openPushTarget) : undefined), [userId])
}
