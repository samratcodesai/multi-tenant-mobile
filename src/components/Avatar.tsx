import React from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { API_URL } from '../config'
import type { PublicStatus } from '../lib/presence'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'
import type { Palette } from '../theme'

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function presenceColor(palette: Palette, status: PublicStatus | undefined) {
  switch (status) {
    case 'available':
      return palette.presenceOnline
    case 'away':
      return palette.presenceAway
    case 'busy':
    case 'in_call':
      return palette.presenceBusy
    case 'do_not_disturb':
      return palette.presenceDnd
    default:
      return palette.presenceOffline
  }
}

export function PresenceDot({ status, size = 10 }: { status?: PublicStatus; size?: number }) {
  const palette = usePalette()
  return (
    <View
      accessibilityLabel={status ?? 'offline'}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: palette.surface,
        backgroundColor: presenceColor(palette, status),
      }}
    />
  )
}

export function Avatar({
  name,
  imageUrl,
  size = 36,
  status,
}: {
  name: string
  imageUrl?: string | null
  size?: number
  status?: PublicStatus
}) {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  return (
    <View style={{ width: size, height: size }}>
      {imageUrl && token ? (
        <Image
          accessibilityIgnoresInvertColors
          source={{ uri: API_URL + imageUrl, headers: { Authorization: 'Bearer ' + token } }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
        />
      ) : (
        <View style={[styles.fallback, { width: size, height: size, borderRadius: size / 2, backgroundColor: palette.accentSubtle }]}>
          <Text style={{ color: palette.accent, fontWeight: '700', fontSize: size * 0.38 }}>{initials(name)}</Text>
        </View>
      )}
      {status !== undefined && (
        <View style={styles.dot}>
          <PresenceDot status={status} size={Math.max(10, size * 0.32)} />
        </View>
      )}
    </View>
  )
}

export function Badge({ count }: { count: number }) {
  const palette = usePalette()
  if (count <= 0) return null
  return (
    <View style={[styles.badge, { backgroundColor: palette.accent }]}>
      <Text style={{ color: palette.accentForeground, fontSize: 12, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', right: -2, bottom: -2 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
})
