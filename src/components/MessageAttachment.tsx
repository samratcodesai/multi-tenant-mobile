import React, { useState } from 'react'
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import type { Attachment } from '../lib/schemas'
import { API_URL } from '../config'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'

export function MessageAttachment({ file, outgoing }: { file: Attachment; outgoing: boolean }) {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  const [preview, setPreview] = useState(false)
  const [failed, setFailed] = useState(false)
  const image = file.mime.startsWith('image/')
  const source = { uri: API_URL + '/attachments/' + file.id, headers: token ? { Authorization: 'Bearer ' + token } : undefined }

  if (!image) {
    return (
      <View style={[styles.file, { borderColor: outgoing ? palette.accentForeground : palette.border }]}>
        <Text style={{ color: outgoing ? palette.accentForeground : palette.accent }}>{'\u{1F4CE} ' + file.name}</Text>
      </View>
    )
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={'View image ' + file.name}
        onPress={() => setPreview(true)}
        style={styles.preview}
      >
        {failed ? (
          <Text style={{ color: palette.textSecondary }}>Image preview unavailable · {file.name}</Text>
        ) : (
          <Image source={source} onError={() => setFailed(true)} resizeMode="cover" style={styles.thumbnail} />
        )}
      </Pressable>
      <Modal visible={preview} transparent animationType="fade" onRequestClose={() => setPreview(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close image preview" onPress={() => setPreview(false)} style={styles.backdrop}>
          <View pointerEvents="none" style={styles.fullImageWrap}>
            {!failed && <Image source={source} onError={() => setFailed(true)} resizeMode="contain" style={styles.fullImage} />}
            <Text style={styles.caption}>{file.name}</Text>
          </View>
        </Pressable>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  file: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 6, marginTop: 4 },
  preview: { marginTop: 6, overflow: 'hidden', borderRadius: 10 },
  thumbnail: { width: 220, height: 150, backgroundColor: '#77777722' },
  backdrop: { flex: 1, backgroundColor: '#000000EE', alignItems: 'center', justifyContent: 'center', padding: 16 },
  fullImageWrap: { width: '100%', height: '90%', alignItems: 'center', justifyContent: 'center' },
  fullImage: { width: '100%', height: '100%' },
  caption: { color: '#ffffff', marginTop: 8 },
})
