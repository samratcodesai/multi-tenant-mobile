import React from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { TextInputProps } from 'react-native'
import { usePalette } from '../theme'

export function ActionButton({ label, onPress, disabled = false, danger = false }: {
  label: string; onPress: () => void; disabled?: boolean; danger?: boolean
}) {
  const palette = usePalette()
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, { borderColor: palette.border, backgroundColor: pressed ? palette.surfaceRaised : palette.surface, opacity: disabled ? 0.55 : 1 }]}>
    <Text style={[styles.label, { color: danger ? palette.danger : palette.accent }]}>{label}</Text>
  </Pressable>
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const palette = usePalette()
  return <View style={styles.field}>
    <Text style={[styles.label, { color: palette.foreground }]}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor={palette.textSecondary}
      style={[styles.input, { color: palette.foreground, borderColor: palette.border, backgroundColor: palette.surface }, style]} />
  </View>
}

export function Note({ text, error = false }: { text: string; error?: boolean }) {
  const palette = usePalette()
  return <Text accessibilityLiveRegion="polite" accessibilityRole={error ? 'alert' : undefined}
    style={{ color: error ? palette.danger : palette.textSecondary }}>{text}</Text>
}

const styles = StyleSheet.create({
  field: { gap: 5 },
  label: { fontWeight: '600', fontSize: 15 },
  input: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 12 },
  button: { minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, justifyContent: 'center', paddingHorizontal: 12 },
})
