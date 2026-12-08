import React, { useEffect } from 'react'
import { CallRoom } from './CallRoom'
import { holdCall } from '../lib/callPresence'
import { getSocket } from '../lib/socket'
import { useAuthStore } from '../stores/authStore'
import { useMeetingsStore, type MeetingCall } from '../stores/meetingsStore'

export function MeetingCallView({ call, onLeave }: { call: MeetingCall; onLeave: () => void }) {
  const sessionToken = useAuthStore((state) => state.token)

  // Shows "In a call" to teammates and keeps chat calls from ringing while the meeting is open.
  useEffect(() => (sessionToken ? holdCall(getSocket(sessionToken), call.meetingId) : undefined), [sessionToken, call.meetingId])

  return <CallRoom serverUrl={call.serverUrl} token={call.token} title="Meeting call" leaveLabel="Leave meeting" onLeave={onLeave}
    onFailure={(reason) => {
      useMeetingsStore.setState({
        actionError: reason === 'disconnected'
          ? 'The call disconnected. Check your connection; you can rejoin if the meeting is still available.'
          : 'The call could not connect. Check your network and LiveKit configuration, then try joining again.',
      })
      useMeetingsStore.getState().leave()
    }} />
}
