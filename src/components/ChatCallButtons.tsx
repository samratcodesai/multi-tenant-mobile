import React, { createElement } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useRoute } from '@react-navigation/native'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useChatCallsStore, type ChatCallMode } from '../stores/chatCallsStore'
import { useMeetingsStore } from '../stores/meetingsStore'
import { usePalette } from '../theme'

/** Audio/video call buttons for the DM or group whose screen hosts this header. */
export function ChatCallButtons() {
  const palette = usePalette()
  const route = useRoute<RouteProp<RootStackParamList, 'DirectMessage' | 'Group'>>()
  const kind = route.name === 'Group' ? 'group' : 'dm'
  const conversationId = 'groupId' in route.params ? route.params.groupId : route.params.userId
  const ownId = useAuthStore((state) => state.user?.id)
  const busy = useChatCallsStore((state) => state.busy || !!state.current)
  const meeting = useMeetingsStore((state) => !!state.call)
  if (kind === 'dm' && conversationId === ownId) return null
  const disabled = busy || meeting

  const button = (mode: ChatCallMode, glyph: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Start ' + mode + ' call'}
      accessibilityHint={disabled ? 'Leave your current call first' : undefined}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => useChatCallsStore.getState().start(kind, conversationId, mode)}
      style={[styles.button, disabled ? styles.disabled : undefined]}
    >
      <Text style={[styles.glyph, { color: palette.accent }]}>{glyph}</Text>
    </Pressable>
  )
  return (
    <View style={styles.row}>
      {button('audio', '\u{1F4DE}')}
      {button('video', '\u{1F4F9}')}
    </View>
  )
}

export const groupHeaderRight = () => createElement(ChatCallButtons)

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  button: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  glyph: { fontSize: 18 },
  disabled: { opacity: 0.4 },
})
