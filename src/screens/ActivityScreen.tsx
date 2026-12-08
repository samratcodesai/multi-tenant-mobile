import React, { useCallback } from 'react'
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ActionButton, Note } from '../components/FormControls'
import type { RootStackParamList } from '../navigation/types'
import { useActivityStore } from '../stores/activityStore'
import type { ActivityItem } from '../stores/activityStore'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'

const filters = [{ value: 'all', label: 'All activity' }, { value: 'unread', label: 'Unread' }] as const
const kinds = [
  { value: 'all', label: 'All types' }, { value: 'mention', label: 'Mentions' },
  { value: 'dm', label: 'Direct messages' }, { value: 'meeting', label: 'Meetings' }, { value: 'task', label: 'Tasks' },
] as const

function FilterChip({ label, selected, disabled, onPress }: {
  label: string; selected: boolean; disabled: boolean; onPress: () => void
}) {
  const palette = usePalette()
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
    onPress={onPress} style={[styles.chip, { backgroundColor: selected ? palette.accent : palette.surface, borderColor: palette.border }]}>
    <Text style={{ color: selected ? palette.accentForeground : palette.foreground }}>{label}</Text>
  </Pressable>
}

export function ActivityScreen() {
  const palette = usePalette()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const activity = useActivityStore()
  useFocusEffect(useCallback(() => {
    const store = useActivityStore.getState()
    store.setVisible(true)
    store.load()
    return () => store.setVisible(false)
  }, []))

  async function openActivity(item: ActivityItem) {
    const token = useAuthStore.getState().token
    if (!item.readAt && !(await activity.markRead(item.id)).ok) return
    if (!token || useAuthStore.getState().token !== token || !useActivityStore.getState().visible) return
    if (item.kind === 'dm') navigation.navigate('DirectMessage', { userId: item.conversationId })
    else if (item.kind === 'mention') navigation.navigate('Channel', { channelId: item.conversationId })
    else if (item.kind === 'task') navigation.navigate('TaskDetail', { taskId: item.conversationId })
    else navigation.navigate('Main', { screen: 'Meetings', params: { meetingId: item.conversationId } })
  }

  const busy = activity.saving || activity.loading
  return <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
    <FlatList
      data={activity.items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={activity.loading} onRefresh={activity.load} tintColor={palette.accent} />}
      ListHeaderComponent={<View style={styles.header}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.foreground }]}>Activity</Text>
          <Text accessibilityLiveRegion="polite" style={{ color: palette.accent }}>
            {activity.countError ? 'Count unavailable' : activity.unreadCount + ' unread'}
          </Text>
        </View>
        <View accessibilityLabel="Activity visibility" style={styles.choices}>
          {filters.map(({ value, label }) => <FilterChip key={value} label={label} selected={activity.filter === value}
            disabled={activity.saving} onPress={() => activity.setFilters(value, activity.kind)} />)}
        </View>
        <View accessibilityLabel="Activity type" style={styles.choices}>
          {kinds.map(({ value, label }) => <FilterChip key={value} label={label} selected={activity.kind === value}
            disabled={activity.saving} onPress={() => activity.setFilters(activity.filter, value)} />)}
        </View>
        <ActionButton label={activity.saving ? 'Saving...' : 'Mark all read'} disabled={busy || !activity.watermark || !activity.unreadCount}
          onPress={activity.markAllRead} />
        <Note text="Reading an activity notification does not mark its chat messages read. Mark all read covers all types up to your latest inbox refresh." />
        {(activity.error || activity.countError) && <>
          <Note text={activity.error || activity.countError || ''} error />
          <ActionButton label="Retry activity" disabled={busy} onPress={activity.load} />
        </>}
        {activity.actionError && <Note text={activity.actionError} error />}
      </View>}
      ListEmptyComponent={activity.loading ? <ActivityIndicator color={palette.accent} accessibilityLabel="Loading activity" /> :
        activity.loaded && !activity.error ? <Note text={activity.previous.length ? 'No more activity on this page. Go back to newer updates.' :
          activity.filter === 'unread' ? 'No unread notifications match these filters.' :
            'New direct messages, mentions, meeting invitations and task updates will appear here. Earlier updates are not imported.'} /> : undefined}
      renderItem={({ item }) => {
        const heading = item.actorName + (item.kind === 'mention' ? ' mentioned you in #' + item.conversationName :
          item.kind === 'meeting' ? ' shared a meeting update: ' + item.conversationName :
            item.kind === 'task' ? ' shared a task update: ' + item.conversationName : ' sent you a message')
        return <View style={[styles.card, { backgroundColor: palette.surface, borderColor: item.readAt ? palette.border : palette.accent }]}>
          <Text style={[styles.itemTitle, { color: palette.foreground }]}>{heading}</Text>
          {!item.readAt && <Text style={{ color: palette.accent }}>Unread</Text>}
          <Text style={[styles.date, { color: palette.textSecondary }]}>{new Date(item.createdAt).toLocaleString([], {
            month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
          })}</Text>
          <Text style={{ color: palette.foreground }} selectable>{item.preview}</Text>
          {item.kind === 'dm' || item.kind === 'mention' ?
            <ActionButton label="Open conversation" disabled={busy} onPress={() => openActivity(item)} /> :
            item.kind === 'task'
              ? <ActionButton label="Open task" disabled={busy} onPress={() => openActivity(item)} />
              : <ActionButton label="Open meeting" disabled={busy} onPress={() => openActivity(item)} />}
          {!item.readAt && <ActionButton label="Mark read" disabled={busy} onPress={() => activity.markRead(item.id)} />}
        </View>
      }}
      ListFooterComponent={activity.previous.length > 0 || activity.nextCursor ? <View style={styles.pagination}>
        <ActionButton label="Newer" disabled={busy || !activity.previous.length} onPress={activity.back} />
        <Note text={'Page ' + (activity.previous.length + 1)} />
        <ActionButton label="Older" disabled={busy || !activity.nextCursor} onPress={activity.next} />
      </View> : undefined}
    />
  </SafeAreaView>
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  header: { gap: 12, marginBottom: 16 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 24, fontWeight: '800' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  card: { padding: 14, borderWidth: 1, borderRadius: 12, gap: 10, marginBottom: 12 },
  itemTitle: { fontSize: 15, fontWeight: '700' },
  date: { fontSize: 12 },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
})
