import React, { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Note } from '../components/FormControls'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { searchExcerpt, useMessageSearchStore } from '../stores/messageSearchStore'
import type { SearchMessage } from '../stores/messageSearchStore'
import { usePalette } from '../theme'

function SearchResult({ item, term, selected, onPress }: {
  item: SearchMessage
  term: string
  selected: boolean
  onPress: () => void
}) {
  const palette = usePalette()
  const excerpt = searchExcerpt(item.content || 'Attachment', term)
  const title = item.kind === 'channel' ? '#' + item.conversationName : item.conversationName
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.result, { borderColor: selected ? palette.accent : palette.border, backgroundColor: selected ? palette.accentSubtle : palette.surface }]}
    >
      <Text style={[styles.resultTitle, { color: palette.foreground }]}>{title}</Text>
      <Text style={[styles.meta, { color: palette.textSecondary }]}>
        {item.senderName} · {new Date(item.createdAt).toLocaleString()}{item.parentMessageId ? ' · Thread reply' : ''}
      </Text>
      <Text numberOfLines={3} style={[styles.messageContent, { color: palette.foreground }]}>
        {excerpt.before}<Text style={[styles.highlight, { color: palette.accent }]}>{excerpt.match}</Text>{excerpt.after}
      </Text>
    </Pressable>
  )
}

export function MessageSearchScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'MessageSearch'>) {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  const store = useMessageSearchStore()
  const { query: term, items, nextCursor, loading, error, context, contextLoading, contextError, setQuery, search, loadContext } = store
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId])

  useEffect(() => {
    if (!token || term.trim().length < 2) return
    const timer = setTimeout(() => search(token), 300)
    return () => clearTimeout(timer)
  }, [term, token, search])

  function choose(item: SearchMessage) {
    setSelectedId(item.id)
    if (token) loadContext({ kind: item.kind, conversationId: item.conversationId, id: item.id }, token)
  }

  function openConversation(item: SearchMessage) {
    if (item.kind === 'dm') navigation.navigate('DirectMessage', { userId: item.conversationId })
    else if (item.parentMessageId) navigation.navigate('Thread', { channelId: item.conversationId, rootMessageId: item.parentMessageId })
    else navigation.navigate('Channel', { channelId: item.conversationId })
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.contentContainer}>
        <Text style={[styles.heading, { color: palette.foreground }]}>Search message history</Text>
        <TextInput
          value={term}
          onChangeText={(value) => { setSelectedId(null); setQuery(value) }}
          placeholder="Search at least 2 characters"
          accessibilityLabel="Search message history"
          placeholderTextColor={palette.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={200}
          returnKeyType="search"
          style={[styles.input, { color: palette.foreground, backgroundColor: palette.surface, borderColor: palette.border }]}
        />
        <Text style={{ color: palette.textSecondary }}>Search messages in conversations you can access. Newer messages are not marked read by search.</Text>
        {term.trim().length < 2 ? <Note text="Enter at least 2 characters to search." /> : null}
        {loading && !items.length ? <ActivityIndicator color={palette.accent} /> : null}
        {error ? <Note text={error} error /> : null}
        {error && token ? <Pressable accessibilityRole="button" onPress={() => search(token, items.length > 0)}><Text style={[styles.actionText, { color: palette.accent }]}>Retry search</Text></Pressable> : null}
        {!loading && !error && term.trim().length >= 2 && !items.length ? <Note text="No matching messages." /> : null}
        {items.map((item) => (
          <SearchResult key={item.kind + ':' + item.id} item={item} term={term} selected={selectedId === item.id}
            onPress={() => choose(item)} />
        ))}
        {nextCursor && token ? (
          <Pressable accessibilityRole="button" disabled={loading} onPress={() => search(token, true)} style={styles.loadMore}>
            <Text style={[styles.actionText, { color: palette.accent }]}>{loading ? 'Loading...' : 'Load more messages'}</Text>
          </Pressable>
        ) : null}
        {selected ? (
          <View style={[styles.context, { borderColor: palette.accent, backgroundColor: palette.surface }]}>
            <Text style={[styles.contextHeading, { color: palette.foreground }]}>Message context</Text>
            <Text style={{ color: palette.textSecondary }}>Up to 10 messages before and after the match.</Text>
            {contextLoading ? <ActivityIndicator color={palette.accent} /> : null}
            {contextError ? <Note text={contextError} error /> : null}
            {contextError && token ? (
              <Pressable accessibilityRole="button" onPress={() => loadContext({ kind: selected.kind, conversationId: selected.conversationId, id: selected.id }, token)}>
                <Text style={[styles.actionText, { color: palette.accent }]}>Retry context</Text>
              </Pressable>
            ) : null}
            {context?.targetId === selected.id ? context.items.map((row) => (
              <View key={row.id} style={[styles.contextRow, row.id === selected.id && { borderColor: palette.accent, backgroundColor: palette.accentSubtle }]}>
                <Text style={[styles.resultTitle, { color: palette.foreground }]}>{row.senderName} · {new Date(row.createdAt).toLocaleString()}</Text>
                <Text style={[styles.messageContent, { color: palette.foreground }]}>{row.deletedAt ? 'Message deleted' : row.content || 'Attachment'}</Text>
              </View>
            )) : null}
            <Pressable accessibilityRole="button" onPress={() => openConversation(selected)} style={[styles.openButton, { backgroundColor: palette.accent }]}>
              <Text style={[styles.actionText, { color: palette.accentForeground }]}>Open conversation</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  contentContainer: { padding: 16, paddingBottom: 36, gap: 12 },
  heading: { fontSize: 20, fontWeight: '800' },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  result: { borderWidth: 1, borderRadius: 10, padding: 12 },
  resultTitle: { fontSize: 15, fontWeight: '700' },
  meta: { marginTop: 3 },
  highlight: { fontWeight: '800' },
  actionText: { fontWeight: '700' },
  messageContent: { marginTop: 8, fontSize: 14, lineHeight: 20 },
  loadMore: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  context: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  contextHeading: { fontSize: 17, fontWeight: '800' },
  contextRow: { borderWidth: 1, borderColor: 'transparent', borderRadius: 8, padding: 10 },
  openButton: { minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
})
