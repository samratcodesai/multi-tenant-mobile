import React, { useCallback, useMemo, useRef } from 'react'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import type { ListViewToken } from 'react-native'
import { REACTION_OPTIONS } from '../lib/schemas'
import type { MutableMessage } from '../lib/schemas'
import { usePalette } from '../theme'
import { Avatar } from './Avatar'

export interface ChatRow extends MutableMessage {
  authorId: string
  authorName: string
  content: string
  quote?: { senderName: string; content: string; deleted?: boolean } | null
  replyCount?: number
}

function pad(value: number) {
  return value < 10 ? '0' + value : String(value)
}

export function formatTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const time = pad(date.getHours()) + ':' + pad(date.getMinutes())
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return time
  return date.getDate() + '/' + (date.getMonth() + 1) + ' ' + time
}

export function MessageList({
  rows,
  ownId,
  bubbles,
  avatars,
  page,
  onLoadOlder,
  onRetry,
  onNewestVisible,
  onLongPress,
  empty,
  footer,
}: {
  rows: ChatRow[]
  ownId: string
  /** DM-style layout: own messages on the right, theirs on the left. */
  bubbles: boolean
  avatars?: Record<string, string | null | undefined>
  page: { loading: boolean; loaded: boolean; error: string | null; nextCursor: string | null }
  onLoadOlder: () => void
  onRetry: () => void
  onNewestVisible: (row: ChatRow) => void
  onLongPress?: (row: ChatRow) => void
  empty: string
  footer?: React.ReactNode
}) {
  const palette = usePalette()
  const data = useMemo(() => [...rows].reverse(), [rows])

  const onNewest = useRef(onNewestVisible)
  onNewest.current = onNewestVisible
  // FlatList does not allow this callback to change after mount, so it reads the latest handler through a ref.
  const viewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    // Inverted list: index 0 is the newest message.
    const newest = viewableItems.find((item) => item.index === 0)?.item as ChatRow | undefined
    if (newest) onNewest.current(newest)
  }, [])
  const viewability = useMemo(() => ({ itemVisiblePercentThreshold: 50 }), [])

  const renderItem = useCallback(
    ({ item, index }: { item: ChatRow; index: number }) => {
      const own = item.authorId === ownId
      const older = data[index + 1]
      const grouped = !!older && older.authorId === item.authorId && Date.parse(item.createdAt) - Date.parse(older.createdAt) < 5 * 60_000
      const deleted = !!item.deletedAt
      const pending = !item.sequence
      const reactions = REACTION_OPTIONS.flatMap((option) => {
        const users = item.reactions?.[option.id] ?? []
        return users.length ? [{ ...option, count: users.length, mine: users.includes(ownId) }] : []
      })
      const right = bubbles && own
      return (
        <Pressable
          onLongPress={onLongPress && !deleted && !pending ? () => onLongPress(item) : undefined}
          accessibilityHint={onLongPress ? 'Long press for message actions' : undefined}
          style={[styles.row, { flexDirection: right ? 'row-reverse' : 'row', marginTop: grouped ? 2 : 10, opacity: pending ? 0.6 : 1 }]}
        >
          {!right && (
            <View style={styles.avatarSlot}>
              {!grouped && <Avatar name={item.authorName} imageUrl={avatars?.[item.authorId]} size={32} />}
            </View>
          )}
          <View style={[styles.body, { alignItems: right ? 'flex-end' : 'flex-start' }]}>
            {!grouped && (
              <View style={[styles.meta, { flexDirection: right ? 'row-reverse' : 'row' }]}>
                {!right && <Text style={[styles.name, { color: palette.foreground }]}>{own ? 'You' : item.authorName}</Text>}
                <Text style={[styles.time, { color: palette.textSecondary }]}>{pending ? 'Sending...' : formatTime(item.createdAt)}</Text>
              </View>
            )}
            <View
              style={[
                bubbles && styles.bubble,
                bubbles && { backgroundColor: own ? palette.accent : palette.surface, borderColor: palette.border },
                bubbles && !own && styles.bubbleBorder,
              ]}
            >
              {item.quote && (
                <View style={[styles.quote, { borderLeftColor: own && bubbles ? palette.accentForeground : palette.accent }]}>
                  <Text style={[styles.quoteName, { color: own && bubbles ? palette.accentForeground : palette.accent }]}>
                    {item.quote.senderName}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={{
                      color: own && bubbles ? palette.accentForeground : palette.textSecondary,
                      fontStyle: item.quote.deleted ? 'italic' : 'normal',
                    }}
                  >
                    {item.quote.content}
                  </Text>
                </View>
              )}
              <Text
                style={[
                  styles.content,
                  {
                    color: deleted ? palette.textSecondary : own && bubbles ? palette.accentForeground : palette.foreground,
                    fontStyle: deleted ? 'italic' : 'normal',
                  },
                ]}
              >
                {deleted ? 'This message was deleted' : item.content}
                {!deleted && item.editedAt ? <Text style={{ fontSize: 12 }}>{'  (edited)'}</Text> : null}
              </Text>
              {!deleted &&
                item.attachments?.map((file) => (
                  <Text key={file.id} style={{ color: own && bubbles ? palette.accentForeground : palette.accent, marginTop: 4 }}>
                    {'\u{1F4CE} ' + file.name}
                  </Text>
                ))}
            </View>
            {!deleted && reactions.length > 0 && (
              <View style={[styles.reactions, { justifyContent: right ? 'flex-end' : 'flex-start' }]}>
                {reactions.map((reaction) => (
                  <View
                    key={reaction.id}
                    accessibilityLabel={reaction.label + ' ' + reaction.count}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: reaction.mine ? palette.accentSubtle : palette.surfaceRaised,
                        borderColor: reaction.mine ? palette.accent : 'transparent',
                      },
                    ]}
                  >
                    <Text style={{ color: palette.foreground, fontSize: 13 }}>{reaction.emoji + ' ' + reaction.count}</Text>
                  </View>
                ))}
              </View>
            )}
            {!!item.replyCount && (
              <Text style={{ color: palette.accent, fontSize: 13, marginTop: 4 }}>
                {item.replyCount + (item.replyCount === 1 ? ' reply' : ' replies')}
              </Text>
            )}
          </View>
        </Pressable>
      )
    },
    [data, ownId, bubbles, avatars, palette, onLongPress],
  )

  if (!page.loaded && page.loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={palette.accent} />
      </View>
    )
  }
  if (!page.loaded && page.error) {
    return (
      <View style={styles.center}>
        <Text style={{ color: palette.danger, textAlign: 'center', marginBottom: 12 }}>{page.error}</Text>
        <Pressable accessibilityRole="button" onPress={onRetry} style={[styles.retry, { backgroundColor: palette.accent }]}>
          <Text style={{ color: palette.accentForeground, fontWeight: '700' }}>Retry</Text>
        </Pressable>
      </View>
    )
  }
  return (
    <FlatList
      inverted
      data={data}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      onEndReached={page.nextCursor ? onLoadOlder : undefined}
      onEndReachedThreshold={0.3}
      onViewableItemsChanged={viewable}
      viewabilityConfig={viewability}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={footer ? <>{footer}</> : undefined}
      ListFooterComponent={
        page.loading ? (
          <ActivityIndicator style={styles.older} color={palette.accent} />
        ) : page.error ? (
          <Text onPress={onLoadOlder} style={[styles.older, { color: palette.danger, textAlign: 'center' }]}>
            {page.error + ' Tap to retry.'}
          </Text>
        ) : undefined
      }
      ListEmptyComponent={<Text style={[styles.empty, { color: palette.textSecondary }]}>{empty}</Text>}
    />
  )
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 12, paddingVertical: 8, flexGrow: 1 },
  row: { gap: 8 },
  avatarSlot: { width: 32 },
  body: { flexShrink: 1, maxWidth: '85%' },
  meta: { gap: 8, alignItems: 'baseline', marginBottom: 2 },
  name: { fontWeight: '700', fontSize: 14 },
  time: { fontSize: 12 },
  bubble: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleBorder: { borderWidth: StyleSheet.hairlineWidth },
  content: { fontSize: 16, lineHeight: 22 },
  quote: { borderLeftWidth: 3, paddingLeft: 8, marginBottom: 6 },
  quoteName: { fontWeight: '700', fontSize: 13 },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  chip: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  retry: { borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  older: { marginVertical: 12 },
  empty: { textAlign: 'center', marginTop: 40, transform: [{ scaleY: -1 }] },
})
