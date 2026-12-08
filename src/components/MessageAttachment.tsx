import React, { useEffect, useRef, useState } from 'react'
import { Alert, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import type { Attachment } from '../lib/schemas'
import { API_URL } from '../config'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'
import { saveAttachment } from '../lib/saveAttachment'
import { failure } from '../lib/http'

export function MessageAttachment({ file, outgoing }: { file: Attachment; outgoing: boolean }) {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  const [preview, setPreview] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    setSaving(false)
    return () => { active.current?.abort(); active.current = null }
  }, [token, file.id])
  async function download() {
    if (active.current || !token) return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    try {
      const result = await saveAttachment(file, token, controller.signal)
      if (result === 'saved' && !controller.signal.aborted) Alert.alert('File saved', 'Open it from the location you selected.')
    } catch (error) {
      if (!controller.signal.aborted) Alert.alert('File not saved', failure(error, 'Could not save this attachment. Please retry.'))
    } finally {
      if (active.current === controller) { active.current = null; setSaving(false) }
    }
  }
  const image = file.mime.startsWith('image/')
  const source = { uri: API_URL + '/attachments/' + file.id, headers: token ? { Authorization: 'Bearer ' + token } : undefined }

  if (!image) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={'Save ' + file.name} disabled={saving || !token} onPress={download}
        style={[styles.file, { borderColor: outgoing ? palette.accentForeground : palette.border }]}>
        <Text style={{ color: outgoing ? palette.accentForeground : palette.accent }}>{'\u{1F4CE} ' + file.name}</Text>
        <Text style={{ color: outgoing ? palette.accentForeground : palette.accent }}>{saving ? 'Saving...' : 'Save file'}</Text>
      </Pressable>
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
  file: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 6, marginTop: 4, minHeight: 44 },
  preview: { marginTop: 6, overflow: 'hidden', borderRadius: 10 },
  thumbnail: { width: 220, height: 150, backgroundColor: '#77777722' },
  backdrop: { flex: 1, backgroundColor: '#000000EE', alignItems: 'center', justifyContent: 'center', padding: 16 },
  fullImageWrap: { width: '100%', height: '90%', alignItems: 'center', justifyContent: 'center' },
  fullImage: { width: '100%', height: '100%' },
  caption: { color: '#ffffff', marginTop: 8 },
})
