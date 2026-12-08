import React, { useCallback, useEffect, useState } from 'react'
import { AppState, BackHandler, Modal, Pressable, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CallRoom } from './CallRoom'
import { getSocket } from '../lib/socket'
import { useAuthStore } from '../stores/authStore'
import { useChatCallsStore, type ChatCall } from '../stores/chatCallsStore'
import { usePalette } from '../theme'

const REFRESH_MS = 15_000
const HEARTBEAT_MS = 20_000
const NOTICE_MS = 6_000

function IncomingCall({ call }: { call: ChatCall }) {
  const palette = usePalette()
  const busy = useChatCallsStore((state) => state.busy)
  const [expired, setExpired] = useState(() => Date.parse(call.ringUntil) <= Date.now())
  const [ignored, setIgnored] = useState(false)
  const visible = !expired && !ignored

  useEffect(() => {
    const timer = setTimeout(() => {
      setExpired(true)
      useChatCallsStore.getState().refresh()
    }, Math.max(0, Date.parse(call.ringUntil) - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [call.ringUntil])

  useEffect(() => {
    if (!visible) return
    Vibration.vibrate([0, 800, 1000], true)
    return () => Vibration.cancel()
  }, [visible])

  if (!visible) return null
  const caller = call.participants.find((person) => person.id === call.callerId)?.name
  // Android back only silences this phone; the caller keeps ringing until the call is answered elsewhere or times out.
  return <Modal transparent animationType="fade" onRequestClose={() => setIgnored(true)}>
    <View style={[styles.backdrop, { backgroundColor: palette.overlay }]}>
      <View accessibilityViewIsModal accessibilityLabel="Incoming call"
        style={[styles.dialog, { backgroundColor: palette.surface, borderColor: palette.accent }]}>
        <Text style={[styles.eyebrow, { color: palette.accent }]}>{'Incoming ' + call.mode + ' call'}</Text>
        <Text accessibilityRole="header" style={[styles.dialogTitle, { color: palette.foreground }]}>{call.title}</Text>
        {call.kind === 'group' && caller ? <Text style={{ color: palette.textSecondary }}>{caller + ' is calling the group'}</Text> : null}
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
            onPress={() => useChatCallsStore.getState().answer(call, false)}
            style={[styles.choice, { borderColor: palette.border }, busy ? styles.disabled : undefined]}>
            <Text style={[styles.choiceText, { color: palette.danger }]}>Decline</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
            onPress={() => useChatCallsStore.getState().answer(call, true)}
            style={[styles.choice, { backgroundColor: palette.accent, borderColor: palette.accent }, busy ? styles.disabled : undefined]}>
            <Text style={[styles.choiceText, { color: palette.accentForeground }]}>Accept</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

/** Ad-hoc DM and group calls: keeps the call list in sync, rings, and hosts the active call above every screen. */
export function ChatCallOverlay() {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const token = useAuthStore((state) => state.token)
  const userId = useAuthStore((state) => state.user?.id)
  const calls = useChatCallsStore((state) => state.calls)
  const current = useChatCallsStore((state) => state.current)
  const media = useChatCallsStore((state) => state.media)
  const error = useChatCallsStore((state) => state.error)
  const notice = useChatCallsStore((state) => state.notice)
  const [minimizedId, setMinimizedId] = useState<string | null>(null)
  const callId = current?.id
  const hasMedia = !!media
  const minimized = !!callId && minimizedId === callId
  const incoming = calls.find((call) => !call.endedAt &&
    call.participants.some((person) => person.id === userId && person.status === 'ringing'))

  useEffect(() => {
    if (!token) return
    const socket = getSocket(token)
    const changed = (value: unknown) => useChatCallsStore.getState().receive(value)
    const refresh = () => useChatCallsStore.getState().refresh()
    socket.on('chat-call:changed', changed)
    socket.on('connect', refresh)
    if (socket.connected) refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => {
      socket.off('chat-call:changed', changed)
      socket.off('connect', refresh)
      clearInterval(timer)
      appState.remove()
    }
  }, [token])

  useEffect(() => {
    if (!callId || !hasMedia) return
    const heartbeat = () => useChatCallsStore.getState().heartbeat()
    heartbeat()
    const timer = setInterval(heartbeat, HEARTBEAT_MS)
    return () => clearInterval(timer)
  }, [callId, hasMedia])

  useEffect(() => {
    if (!callId || minimized) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setMinimizedId(callId)
      return true
    })
    return () => back.remove()
  }, [callId, minimized])

  useEffect(() => {
    if (!notice || error) return
    const timer = setTimeout(() => {
      if (useChatCallsStore.getState().notice === notice) useChatCallsStore.setState({ notice: null })
    }, NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice, error])

  const onFailure = useCallback((reason: 'disconnected' | 'error') => {
    const store = useChatCallsStore.getState()
    if (store.current?.id !== callId) return
    store.connectionFailed(reason === 'disconnected'
      ? 'The call disconnected. Your microphone and camera have been stopped.'
      : 'The call could not connect. Check your network and LiveKit configuration.')
  }, [callId])
  const leave = useCallback(() => useChatCallsStore.getState().leave(), [])

  const joined = current?.participants.filter((person) => person.status === 'accepted').length ?? 0
  const status = current ? (current.answeredAt ? 'Call answered' : 'Calling…') + ' · ' + joined + ' joined' : ''
  const message = error ?? notice

  return <>
    {current && media ? <View accessibilityLabel="Active chat call" pointerEvents={minimized ? 'none' : 'auto'}
      style={minimized ? styles.collapsed : [StyleSheet.absoluteFill, { backgroundColor: palette.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderColor: palette.border }]}>
        <View style={styles.headerText}>
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.headerTitle, { color: palette.foreground }]}>
            {(current.mode === 'video' ? '\u{1F4F9} ' : '\u{1F4DE} ') + current.title}
          </Text>
          <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ color: palette.textSecondary }}>{status}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Minimize call" onPress={() => setMinimizedId(current.id)}
          style={[styles.headerButton, { borderColor: palette.border }]}>
          <Text style={[styles.choiceText, { color: palette.accent }]}>Minimize</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 16 }]}>
        <CallRoom key={current.id} serverUrl={media.serverUrl} token={media.token}
          title={current.mode === 'video' ? 'Video call' : 'Audio call'} leaveLabel="Leave call"
          microphone camera={media.camera} onLeave={leave} onFailure={onFailure} />
      </ScrollView>
    </View> : null}
    {incoming && !current ? <IncomingCall key={incoming.id} call={incoming} /> : null}
    <View pointerEvents="box-none" style={[styles.dock, { bottom: insets.bottom + 72 }]}>
      {message ? <View accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
        style={[styles.banner, error
          ? { backgroundColor: palette.warningSubtle, borderColor: palette.warning }
          : { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Text style={[styles.bannerText, { color: error ? palette.warning : palette.foreground }]}>{message}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss call notice" hitSlop={8}
          onPress={() => useChatCallsStore.getState().dismiss()} style={styles.dismiss}>
          <Text style={[styles.choiceText, { color: palette.foreground }]}>{'\u2715'}</Text>
        </Pressable>
      </View> : null}
      {current && media && minimized ? <View style={[styles.pill, { backgroundColor: palette.navigation }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={'Expand call: ' + current.title} onPress={() => setMinimizedId(null)}
          style={styles.pillText}>
          <Text numberOfLines={1} style={[styles.choiceText, { color: palette.navigationForeground }]}>{current.title}</Text>
          <Text numberOfLines={1} style={{ color: palette.navigationForeground }}>{status + ' · Tap to expand'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={leave} style={[styles.pillLeave, { borderColor: palette.navigationForeground }]}>
          <Text style={[styles.choiceText, { color: palette.navigationForeground }]}>Leave</Text>
        </Pressable>
      </View> : null}
    </View>
  </>
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 20 },
  dialog: { borderWidth: 1, borderRadius: 16, padding: 20, gap: 10 },
  eyebrow: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  dialogTitle: { fontSize: 20, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 12, marginTop: 8 },
  choice: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  choiceText: { fontWeight: '700', fontSize: 15 },
  disabled: { opacity: 0.5 },
  // Minimized calls stay mounted (so audio continues) but take no space.
  collapsed: { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  headerButton: { minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 12, justifyContent: 'center' },
  body: { padding: 14 },
  dock: { position: 'absolute', left: 12, right: 12, gap: 8 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1, borderRadius: 12, padding: 12 },
  bannerText: { flex: 1, fontSize: 14 },
  dismiss: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
  pillText: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  pillLeave: { minHeight: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center' },
})
