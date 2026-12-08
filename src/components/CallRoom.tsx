import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  useLocalParticipant,
  useTracks,
} from '@livekit/react-native'
import { Track } from 'livekit-client'
import { ActionButton, Note } from './FormControls'
import { usePalette } from '../theme'

type Device = 'camera' | 'microphone'

async function requestAndroidPermission(kind: Device) {
  const permission = kind === 'camera' ? PermissionsAndroid.PERMISSIONS.CAMERA : PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
  const label = kind === 'camera' ? 'Camera' : 'Microphone'
  const result = await PermissionsAndroid.request(permission)
  if (result === PermissionsAndroid.RESULTS.GRANTED) return
  throw new Error(result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
    ? 'Allow ' + label + ' access in Android Settings, then try again.'
    : label + ' permission was denied. Allow it to enable this device.')
}

function MediaControls({ connected }: { connected: boolean }) {
  const palette = usePalette()
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle(kind: Device) {
    if (busy || !connected) return
    setBusy(true)
    setError(null)
    try {
      if (Platform.OS === 'android') {
        await requestAndroidPermission(kind)
      }
      if (kind === 'camera') await localParticipant.setCameraEnabled(!isCameraEnabled)
      else await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message :
        'The device could not be enabled. Check app permissions and device availability.'
      setError(message)
      Alert.alert(kind === 'camera' ? 'Camera unavailable' : 'Microphone unavailable', message)
    } finally {
      setBusy(false)
    }
  }

  return <View style={styles.controlGroup}>
    {error ? <Note text={error} error /> : null}
    <View style={styles.controls}>
      <Pressable accessibilityRole="button" accessibilityState={{ checked: isMicrophoneEnabled, disabled: busy || !connected }}
        disabled={busy || !connected} onPress={() => toggle('microphone')}
        style={[styles.control, { backgroundColor: isMicrophoneEnabled ? palette.accentSubtle : palette.surfaceRaised, borderColor: palette.border }]}>
        <Text style={[styles.controlText, { color: palette.foreground }]}>
          {isMicrophoneEnabled ? 'Mute microphone' : 'Enable microphone'}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ checked: isCameraEnabled, disabled: busy || !connected }}
        disabled={busy || !connected} onPress={() => toggle('camera')}
        style={[styles.control, { backgroundColor: isCameraEnabled ? palette.accentSubtle : palette.surfaceRaised, borderColor: palette.border }]}>
        <Text style={[styles.controlText, { color: palette.foreground }]}>
          {isCameraEnabled ? 'Turn camera off' : 'Enable camera'}
        </Text>
      </Pressable>
    </View>
  </View>
}

function ParticipantVideos() {
  const palette = usePalette()
  const tracks = useTracks([Track.Source.Camera])
  if (!tracks.length) return <Note text="Camera is off for everyone. Audio continues while the call is open." />
  return <View style={styles.videos}>
    {tracks.map((track) => <View key={track.participant.identity + track.source} style={[styles.videoTile, { backgroundColor: palette.surfaceRaised }]}>
      <VideoTrack trackRef={track} style={styles.video} objectFit="contain" />
      <Text style={[styles.videoName, { color: palette.foreground }]}>
        {track.participant.name || 'Participant'}{track.participant.isLocal ? ' (you)' : ''}
      </Text>
    </View>)}
  </View>
}

export interface CallRoomProps {
  serverUrl: string
  token: string
  title: string
  leaveLabel: string
  /** Devices to turn on as soon as the call connects (after Android permission). */
  microphone?: boolean
  camera?: boolean
  onLeave: () => void
  onFailure: (reason: 'disconnected' | 'error') => void
}

/** The LiveKit room shared by meetings and chat calls: audio session, permissions, videos and device controls. */
export function CallRoom({ serverUrl, token, title, leaveLabel, microphone = false, camera = false, onLeave, onFailure }: CallRoomProps) {
  const palette = usePalette()
  const leaving = useRef(false)
  const active = useRef(true)
  const [devices, setDevices] = useState<{ audio: boolean; video: boolean } | null>(null)
  const [audioError, setAudioError] = useState<string | null>(null)
  const [deviceNote, setDeviceNote] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)

  const prepare = useCallback(async () => {
    setAudioError(null)
    try {
      await AudioSession.startAudioSession()
    } catch (error) {
      if (active.current) setAudioError(error instanceof Error
        ? 'Call audio could not start: ' + error.message
        : 'Call audio could not start. Check audio permissions and try again.')
      return
    }
    const allowed = async (kind: Device, wanted: boolean) => {
      if (!wanted || Platform.OS !== 'android') return wanted
      try {
        await requestAndroidPermission(kind)
        return true
      } catch (error) {
        if (active.current) setDeviceNote((error instanceof Error ? error.message : 'Permission denied.') + ' You joined with it off.')
        return false
      }
    }
    const audio = await allowed('microphone', microphone)
    const video = await allowed('camera', camera)
    if (active.current) setDevices({ audio, video })
  }, [microphone, camera])

  useEffect(() => {
    active.current = true
    prepare()
    return () => {
      active.current = false
      AudioSession.stopAudioSession().catch((error: unknown) => {
        console.warn('Call audio session cleanup failed:', error)
      })
    }
  }, [prepare])

  function failed(reason: 'disconnected' | 'error') {
    if (leaving.current) return
    onFailure(reason)
  }

  return <View style={[styles.call, { backgroundColor: palette.surface, borderColor: palette.border }]}>
    <Text accessibilityRole="header" style={[styles.callTitle, { color: palette.foreground }]}>{title}</Text>
    <Text accessibilityLiveRegion="polite" style={{ color: palette.textSecondary }}>
      {connected ? 'Connected' : devices ? 'Connecting…' : 'Preparing call audio…'}
    </Text>
    {audioError ? <>
      <Note text={audioError} error />
      <ActionButton label="Retry call audio" onPress={prepare} />
    </> : null}
    {deviceNote ? <Note text={deviceNote} /> : null}
    {devices ? <LiveKitRoom
      serverUrl={serverUrl}
      token={token}
      connect
      audio={devices.audio}
      video={devices.video}
      onConnected={() => setConnected(true)}
      onDisconnected={() => {
        setConnected(false)
        failed('disconnected')
      }}
      onError={(error) => {
        console.error('Call connection failed:', error)
        failed('error')
      }}
      onMediaDeviceFailure={() => setAudioError('Camera or microphone access failed. Check this app’s permissions and device availability.')}
    >
      <ParticipantVideos />
      <MediaControls connected={connected} />
    </LiveKitRoom> : null}
    <Pressable accessibilityRole="button" onPress={() => {
      leaving.current = true
      setConnected(false)
      onLeave()
    }} style={[styles.leave, { backgroundColor: palette.danger }]}>
      <Text style={styles.leaveText}>{leaveLabel}</Text>
    </Pressable>
  </View>
}

const styles = StyleSheet.create({
  call: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 12, minHeight: 220 },
  callTitle: { fontSize: 18, fontWeight: '800' },
  videos: { gap: 10 },
  videoTile: { height: 220, overflow: 'hidden', borderRadius: 10 },
  video: { width: '100%', height: '100%' },
  videoName: { position: 'absolute', left: 8, bottom: 8, padding: 4, fontWeight: '700', backgroundColor: '#00000066' },
  controlGroup: { gap: 8 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  control: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 9, paddingHorizontal: 12 },
  controlText: { fontWeight: '700' },
  leave: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 9 },
  leaveText: { color: '#ffffff', fontWeight: '800' },
})
