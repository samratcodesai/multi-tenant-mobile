import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ActionButton, Note } from '../components/FormControls'
import { API_URL } from '../config'
import { failure } from '../lib/http'
import { saveAttachment } from '../lib/saveAttachment'
import type { SharedFile, SharedFileType } from '../stores/sharedFilesStore'
import { useSharedFilesStore } from '../stores/sharedFilesStore'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'
import { useIsFocused } from '@react-navigation/native'

const filters: { value: SharedFileType; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'image', label: 'Images' },
  { value: 'document', label: 'Documents' },
  { value: 'media', label: 'Audio/video' },
  { value: 'archive', label: 'Archives' },
]

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function SharedFileCard({ file, token }: { file: SharedFile; token: string }) {
  const palette = usePalette()
  const [preview, setPreview] = useState(false)
  const [imageError, setImageError] = useState(false)
  const [saving, setSaving] = useState(false)
  const active = useRef<AbortController | null>(null)
  const isImage = file.mime.startsWith('image/')
  const source = { uri: API_URL + '/attachments/' + file.id, headers: { Authorization: 'Bearer ' + token } }

  useEffect(() => {
    setPreview(false)
    setImageError(false)
    setSaving(false)
    return () => { active.current?.abort(); active.current = null }
  }, [file.id, token])

  async function saveFile() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    try {
      const result = await saveAttachment(file, token, controller.signal)
      if (result === 'saved' && !controller.signal.aborted) {
        Alert.alert('File saved', 'Open it from the location you selected.')
      }
    } catch (error) {
      if (!controller.signal.aborted) Alert.alert('File not saved', failure(error, 'Could not save this attachment. Please retry.'))
    } finally {
      if (active.current === controller) {
        active.current = null
        setSaving(false)
      }
    }
  }

  const extension = file.name.split('.').pop()?.slice(0, 5).toUpperCase() || 'FILE'
  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.fileHeader}>
        <View style={[styles.fileType, { backgroundColor: palette.accentSubtle }]}>
          <Text style={[styles.fileTypeText, { color: palette.accent }]}>{extension}</Text>
        </View>
        <View style={styles.fileInfo}>
          <Text selectable style={[styles.fileName, { color: palette.foreground }]}>{file.name}</Text>
          <Text style={{ color: palette.textSecondary }}>{formatSize(file.size)}{isImage ? ' · Image' : ''}</Text>
        </View>
      </View>
      {isImage && (
        <Pressable accessibilityRole="button" accessibilityLabel={'Preview ' + file.name} onPress={() => setPreview(true)}>
          {imageError
            ? <Note text="Image preview unavailable." />
            : <Image source={source} onError={() => setImageError(true)} resizeMode="cover" style={styles.thumbnail} />}
        </Pressable>
      )}
      <View style={styles.metadata}>
        <Text style={[styles.metadataText, { color: palette.foreground }]}>{file.sharedBy}</Text>
        <Text style={[styles.metadataText, { color: palette.textSecondary }]}>
          # {file.conversationName}{file.parentMessageId ? ' · Thread reply' : ''}
        </Text>
        <Text style={[styles.metadataText, { color: palette.textSecondary }]}>
          {new Date(file.sharedAt).toLocaleString()}
        </Text>
      </View>
      <ActionButton label={saving ? 'Saving...' : 'Save to device'} disabled={saving} onPress={saveFile} />
      {isImage && (
        <Modal visible={preview} transparent animationType="fade" onRequestClose={() => setPreview(false)}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close image preview" onPress={() => setPreview(false)} style={styles.previewBackdrop}>
            <View pointerEvents="none" style={styles.previewContent}>
              {!imageError && <Image source={source} onError={() => setImageError(true)} resizeMode="contain" style={styles.fullImage} />}
              <Text style={styles.previewCaption}>{file.name}</Text>
            </View>
          </Pressable>
        </Modal>
      )}
    </View>
  )
}

export function SharedFilesScreen() {
  const palette = usePalette()
  const focused = useIsFocused()
  const token = useAuthStore((state) => state.token)
  const { query, type, items, nextCursor, loading, loaded, error, setFilters, load } = useSharedFilesStore()

  useEffect(() => {
    if (!focused || !token) return
    const timer = setTimeout(() => load(token), query.trim() ? 300 : 0)
    return () => clearTimeout(timer)
  }, [focused, token, query, type, load])

  const footer = loading && items.length > 0
    ? <ActivityIndicator style={styles.footer} color={palette.accent} />
    : nextCursor && token
      ? <ActionButton label="Load more files" disabled={loading} onPress={() => load(token, true)} />
      : <View style={styles.footer} />
  const empty = loading
    ? <Text style={[styles.empty, { color: palette.textSecondary }]}>Loading shared files...</Text>
    : loaded && !error
      ? <Text style={[styles.empty, { color: palette.textSecondary }]}>
        {query.trim() || type !== 'all' ? 'No files match these filters.' : 'Files shared in channels will appear here.'}
      </Text>
      : null

  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
      <FlatList
        data={items}
        keyExtractor={(file) => file.id}
        renderItem={({ item }) => token ? <SharedFileCard file={item} token={token} /> : null}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={loading && items.length === 0} onRefresh={() => token ? load(token) : undefined} tintColor={palette.accent} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.title, { color: palette.foreground }]}>Shared files</Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              Files shared in your channels. Personal DM files stay private and are not listed here.
            </Text>
            <TextInput
              value={query}
              onChangeText={(value) => setFilters({ query: value })}
              placeholder="Search filenames..."
              accessibilityLabel="Search filenames"
              maxLength={180}
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              placeholderTextColor={palette.textSecondary}
              style={[styles.search, { color: palette.foreground, backgroundColor: palette.surface, borderColor: palette.border }]}
            />
            <View style={styles.filters}>
              {filters.map((filter) => {
                const active = filter.value === type
                return (
                  <Pressable key={filter.value} accessibilityRole="button" accessibilityState={{ selected: active }}
                    onPress={() => setFilters({ type: filter.value })}
                    style={[styles.filter, { backgroundColor: active ? palette.accent : palette.surface, borderColor: active ? palette.accent : palette.border }]}>
                    <Text style={[styles.filterLabel, { color: active ? palette.accentForeground : palette.foreground }]}>{filter.label}</Text>
                  </Pressable>
                )
              })}
            </View>
            {error ? (
              <View style={styles.error}>
                <Note text={error} error />
                <ActionButton label="Retry" disabled={loading || !token} onPress={() => token ? load(token, !!nextCursor) : undefined} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={footer}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 32, gap: 12 },
  header: { gap: 12, marginBottom: 4 },
  title: { fontSize: 24, fontWeight: '800' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  search: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 12 },
  filterLabel: { fontWeight: '600' },
  error: { gap: 8, paddingVertical: 6 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, gap: 10 },
  fileHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fileType: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  fileTypeText: { fontSize: 11, fontWeight: '800' },
  fileInfo: { flex: 1, gap: 4 },
  fileName: { fontSize: 15, fontWeight: '700' },
  metadata: { gap: 3 },
  metadataText: { fontSize: 12 },
  thumbnail: { width: '100%', height: 190, borderRadius: 10, backgroundColor: '#77777722' },
  previewBackdrop: { flex: 1, backgroundColor: '#000000EE', alignItems: 'center', justifyContent: 'center', padding: 16 },
  previewContent: { width: '100%', height: '90%', alignItems: 'center', justifyContent: 'center' },
  fullImage: { width: '100%', height: '100%' },
  previewCaption: { color: '#ffffff', marginTop: 8 },
  empty: { paddingVertical: 28, textAlign: 'center', fontSize: 14 },
  footer: { minHeight: 48, justifyContent: 'center' },
})
