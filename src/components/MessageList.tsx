import React, { useCallback, useMemo, useRef } from 'react'
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { ListViewToken } from 'react-native'
import { REACTION_OPTIONS } from '../lib/schemas'
import type { MutableMessage, ReactionType } from '../lib/schemas'
import { usePalette } from '../theme'
import { Avatar } from './Avatar'
import { MessageAttachment } from './MessageAttachment'

export interface ChatRow extends MutableMessage {
  authorId: string
  authorName: string
  content: string
  quote?: { senderName: string; content: string; deleted?: boolean } | null
  replyCount?: number
  parentMessageId?: string | null
}

type MessageActionHandlers = {
  onEdit?: (row: ChatRow, content: string) => Promise<void>
  onDelete?: (row: ChatRow) => Promise<void>
  onHide?: (row: ChatRow) => Promise<void>
  onReact?: (row: ChatRow, emoji: ReactionType, active: boolean) => Promise<void>
  onReply?: (row: ChatRow) => void
  onThread?: (rootId: string) => void
  isThread?: boolean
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
  actions,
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
  actions?: MessageActionHandlers
  empty: string
  footer?: React.ReactNode
}) {
  const palette = usePalette()
  const data = useMemo(() => [...rows].reverse(), [rows])
  const [selected, setSelected] = React.useState<ChatRow | null>(null)
  const [mode, setMode] = React.useState<'menu' | 'edit' | 'delete' | 'hide'>('menu')
  const [draft, setDraft] = React.useState('')
  const [actionError, setActionError] = React.useState<string | null>(null)
  const [working, setWorking] = React.useState(false)

  const onNewest = useRef(onNewestVisible)
  onNewest.current = onNewestVisible
  // FlatList does not allow this callback to change after mount, so it reads the latest handler through a ref.
  const viewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    // Inverted list: index 0 is the newest message.
    const newest = viewableItems.find((item) => item.index === 0)?.item as ChatRow | undefined
    if (newest) onNewest.current(newest)
  }, [])
  const viewability = useMemo(() => ({ itemVisiblePercentThreshold: 50 }), [])

  const openActions = useCallback((row: ChatRow) => {
    setSelected(row)
    setMode('menu')
    setDraft(row.content)
    setActionError(null)
  }, [])

  function closeActions() {
    if (working) return
    setSelected(null)
    setActionError(null)
  }

  const perform = useCallback(async (action: () => Promise<void>) => {
    if (working) return
    setWorking(true)
    setActionError(null)
    try {
      await action()
      setSelected(null)
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Message action failed. Please retry.')
    } finally {
      setWorking(false)
    }
  }, [working])

  const react = useCallback(async (row: ChatRow, emoji: ReactionType) => {
    if (!actions?.onReact) return
    const active = !(row.reactions?.[emoji] ?? []).includes(ownId)
    await perform(() => actions.onReact?.(row, emoji, active) ?? Promise.resolve())
  }, [actions, ownId, perform])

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
      const actionable = !!actions?.onHide || (!deleted && (!!actions?.onReact || (!!actions?.onEdit && own) || (!!actions?.onDelete && own) || !!actions?.onReply || !!actions?.onThread))
      return (
        <Pressable
          onLongPress={!pending && (onLongPress || actionable) ? () => (onLongPress ? onLongPress(item) : openActions(item)) : undefined}
          accessibilityHint={onLongPress || actionable ? 'Long press for message actions' : undefined}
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
              {!deleted && item.attachments?.map((file) => <MessageAttachment key={file.id} file={file} outgoing={own && bubbles} />)}
            </View>
            {!deleted && reactions.length > 0 && (
              <View style={[styles.reactions, { justifyContent: right ? 'flex-end' : 'flex-start' }]}>
                {reactions.map((reaction) => (
                  <Pressable
                    key={reaction.id}
                    accessibilityRole={actions?.onReact ? 'button' : undefined}
                    accessibilityLabel={reaction.label + ' ' + reaction.count}
                    onPress={actions?.onReact ? () => void react(item, reaction.id) : undefined}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: reaction.mine ? palette.accentSubtle : palette.surfaceRaised,
                        borderColor: reaction.mine ? palette.accent : 'transparent',
                      },
                    ]}
                  >
                    <Text style={{ color: palette.foreground, fontSize: 13 }}>{reaction.emoji + ' ' + reaction.count}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {!!item.replyCount && actions?.onThread && !actions.isThread && (
              <Pressable accessibilityRole="button" onPress={() => actions.onThread?.(item.id)}>
                <Text style={{ color: palette.accent, fontSize: 13, marginTop: 4 }}>
                  {item.replyCount + (item.replyCount === 1 ? ' reply' : ' replies')}
                </Text>
              </Pressable>
            )}
          </View>
        </Pressable>
      )
    },
    [data, ownId, bubbles, avatars, palette, onLongPress, actions, openActions, react],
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
  const ownSelected = selected?.authorId === ownId
  const hasActions = !!selected && !!actions
  return (
    <>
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
      <Modal visible={hasActions} transparent animationType="slide" onRequestClose={closeActions}>
        <Pressable style={styles.actionBackdrop} onPress={closeActions}>
          <Pressable onPress={(event) => event.stopPropagation()} style={[styles.actionSheet, { backgroundColor: palette.surface }]}>
            {selected && mode === 'menu' && (
              <>
                <Text style={[styles.actionTitle, { color: palette.foreground }]} numberOfLines={1}>
                  Message by {selected.authorName}
                </Text>
                {!selected.deletedAt && (
                  <>
                    {actions?.onReply && (
                      <ActionButton label="Reply" onPress={() => { actions.onReply?.(selected); closeActions() }} />
                    )}
                    {actions?.onThread && !actions.isThread && !selected.parentMessageId && (
                      <ActionButton label="Reply in thread" onPress={() => { actions.onThread?.(selected.id); closeActions() }} />
                    )}
                    {actions?.onEdit && ownSelected && <ActionButton label="Edit" onPress={() => { setMode('edit'); setDraft(selected.content) }} />}
                    {actions?.onDelete && ownSelected && (
                      <ActionButton label="Delete for everyone" danger onPress={() => setMode('delete')} />
                    )}
                    {actions?.onReact && (
                      <View style={styles.emojiRow}>
                        {REACTION_OPTIONS.map((option) => (
                          <Pressable key={option.id} accessibilityRole="button" accessibilityLabel={option.label} onPress={() => void react(selected, option.id)} style={styles.emojiButton}>
                            <Text style={{ fontSize: 22 }}>{option.emoji}</Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </>
                )}
                {actions?.onHide && <ActionButton label="Delete for me" onPress={() => setMode('hide')} />}
              </>
            )}
            {selected && mode === 'edit' && (
              <>
                <Text style={[styles.actionTitle, { color: palette.foreground }]}>Edit message</Text>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  maxLength={2000}
                  multiline
                  autoFocus
                  accessibilityLabel="Message text"
                  style={[styles.editInput, { color: palette.foreground, backgroundColor: palette.background, borderColor: palette.border }]}
                />
                <ActionButton
                  label={working ? 'Saving…' : 'Save changes'}
                  disabled={working || !draft.trim() || draft.trim() === selected.content}
                  onPress={() => void perform(() => actions?.onEdit?.(selected, draft.trim()) ?? Promise.resolve())}
                />
              </>
            )}
            {selected && mode === 'delete' && (
              <>
                <Text style={[styles.actionTitle, { color: palette.foreground }]}>Delete for everyone?</Text>
                <Text style={[styles.deleteDescription, { color: palette.textSecondary }]}>
                  Everyone in this conversation will see “Message deleted”. This cannot be undone.
                </Text>
                <ActionButton
                  label={working ? 'Deleting…' : 'Confirm delete'}
                  danger
                  disabled={working}
                  onPress={() => void perform(() => actions?.onDelete?.(selected) ?? Promise.resolve())}
                />
              </>
            )}
            {selected && mode === 'hide' && (
              <>
                <Text style={[styles.actionTitle, { color: palette.foreground }]}>Delete for me?</Text>
                <Text style={[styles.deleteDescription, { color: palette.textSecondary }]}>
                  This message will disappear from your view only. Other people in the chat will still see it.
                </Text>
                <ActionButton
                  label={working ? 'Deleting…' : 'Confirm delete for me'}
                  disabled={working}
                  onPress={() => void perform(() => actions?.onHide?.(selected) ?? Promise.resolve())}
                />
              </>
            )}
            {actionError && <Text accessibilityRole="alert" style={[styles.actionError, { color: palette.danger }]}>{actionError}</Text>}
            <ActionButton label="Cancel" disabled={working} onPress={closeActions} />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

function ActionButton({
  label,
  onPress,
  danger = false,
  disabled = false,
}: {
  label: string
  onPress: () => void
  danger?: boolean
  disabled?: boolean
}) {
  const palette = usePalette()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, { borderColor: palette.border, opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={{ color: danger ? palette.danger : palette.foreground, fontWeight: '600' }}>{label}</Text>
    </Pressable>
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
  actionBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  actionSheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 28, gap: 8 },
  actionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  actionButton: { minHeight: 46, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10 },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingVertical: 8 },
  emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  editInput: { minHeight: 92, maxHeight: 180, borderWidth: 1, borderRadius: 10, padding: 12, textAlignVertical: 'top' },
  deleteDescription: { fontSize: 14, lineHeight: 20, marginBottom: 6 },
  actionError: { fontSize: 13, paddingVertical: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  retry: { borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  older: { marginVertical: 12 },
  empty: { textAlign: 'center', marginTop: 40, transform: [{ scaleY: -1 }] },
})
