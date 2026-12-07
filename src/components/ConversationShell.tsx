import React from 'react'
import { KeyboardAvoidingView, StyleSheet, Text, View } from 'react-native'
import { useHeaderHeight } from '@react-navigation/elements'
import { SafeAreaView } from 'react-native-safe-area-context'
import { usePalette } from '../theme'

/** Message list, typing line and composer, kept above the keyboard on both platforms (Android is edge-to-edge). */
export function ConversationShell({
  typing,
  children,
  composer,
}: {
  typing: string | null
  children: React.ReactNode
  composer: React.ReactNode
}) {
  const palette = usePalette()
  const headerHeight = useHeaderHeight()
  return (
    <SafeAreaView edges={['bottom']} style={[styles.flex, { backgroundColor: palette.conversation }]}>
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={styles.flex}>
        <View style={styles.flex}>{children}</View>
        <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[styles.typing, { color: palette.textSecondary }]}>
          {typing ?? ' '}
        </Text>
        {composer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  typing: { fontSize: 12, fontStyle: 'italic', paddingHorizontal: 16, paddingVertical: 2 },
})
