import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { Result } from '../lib/http'
import { usePalette } from '../theme'

const MAX_LENGTH = 2000
const TYPING_IDLE_MS = 2000

export function Composer({
  placeholder,
  onSend,
  onTyping,
}: {
  placeholder: string
  onSend: (content: string) => Promise<Result>
  onTyping?: (active: boolean) => void
}) {
  const palette = usePalette()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const typing = useRef(false)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function stopTyping() {
    clearTimeout(idle.current)
    if (typing.current) {
      typing.current = false
      onTyping?.(false)
    }
  }

  useEffect(() => stopTyping, []) // eslint-disable-line react-hooks/exhaustive-deps

  function change(value: string) {
    setText(value)
    setError(null)
    if (!onTyping) return
    if (!value.trim()) {
      stopTyping()
      return
    }
    if (!typing.current) {
      typing.current = true
      onTyping(true)
    }
    clearTimeout(idle.current)
    idle.current = setTimeout(stopTyping, TYPING_IDLE_MS)
  }

  async function send() {
    const content = text.trim()
    if (!content || sending) return
    stopTyping()
    setSending(true)
    setText('')
    const result = await onSend(content)
    setSending(false)
    if (!result.ok) {
      // Keep the draft so nothing typed is lost.
      setText((current) => current || content)
      setError(result.message ?? 'Message could not be sent.')
    }
  }

  const disabled = !text.trim() || sending
  return (
    <View style={[styles.wrap, { backgroundColor: palette.surface, borderTopColor: palette.border }]}>
      {error && <Text style={[styles.error, { color: palette.danger }]}>{error}</Text>}
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={change}
          placeholder={placeholder}
          placeholderTextColor={palette.textSecondary}
          multiline
          maxLength={MAX_LENGTH}
          accessibilityLabel={placeholder}
          style={[styles.input, { color: palette.foreground, backgroundColor: palette.background, borderColor: palette.border }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={send}
          style={[styles.send, { backgroundColor: disabled ? palette.surfaceRaised : palette.accent }]}
        >
          {sending ? (
            <ActivityIndicator color={palette.accentForeground} />
          ) : (
            <Text style={{ color: disabled ? palette.textSecondary : palette.accentForeground, fontWeight: '700' }}>Send</Text>
          )}
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 16,
  },
  send: { height: 42, minWidth: 64, borderRadius: 21, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  error: { fontSize: 13, marginBottom: 6 },
})
