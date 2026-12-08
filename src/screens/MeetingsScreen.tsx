import React, { useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native'
import type { RouteProp } from '@react-navigation/native'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'
import { ActionButton, Field, Note } from '../components/FormControls'
import { MeetingCallView } from '../components/MeetingCallView'
import type { MainTabParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useMeetingsStore } from '../stores/meetingsStore'
import type { Meeting, MeetingDraft, MeetingResponse, MeetingView } from '../stores/meetingsStore'
import type { DMUser } from '../stores/dmsStore'
import { usePalette } from '../theme'

type DisplayMode = 'list' | 'calendar'
const listViews: { value: MeetingView; label: string }[] = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'cancelled', label: 'Cancelled' },
]
const responses: { value: MeetingResponse; label: string }[] = [
  { value: 'accepted', label: 'Accept' },
  { value: 'tentative', label: 'Tentative' },
  { value: 'declined', label: 'Decline' },
]

function ignoreFailure(promise: Promise<unknown>) {
  promise.catch(() => undefined)
}

function localDateTime(value: string) {
  const date = new Date(value)
  return String(date.getFullYear()) + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0') + 'T' + String(date.getHours()).padStart(2, '0') + ':' +
    String(date.getMinutes()).padStart(2, '0')
}

function mondayOf(value: Date) {
  const date = new Date(value.getFullYear(), value.getMonth(), value.getDate())
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return date
}

function addDays(value: Date, count: number) {
  const date = new Date(value)
  date.setDate(date.getDate() + count)
  return date
}

function sameDay(left: Date, right: Date) {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

function dateLabel(value: Date) {
  return value.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })
}

function timeLabel(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function dateTimeLabel(value: string) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

function meetingIsOpen(meeting: Meeting, now: number) {
  return meeting.status === 'scheduled' && !meeting.endedAt && Date.parse(meeting.endsAt) > now
}

function Chip({ label, selected, disabled, onPress }: {
  label: string
  selected: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const palette = usePalette()
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }}
    disabled={disabled} onPress={onPress}
    style={[styles.chip, disabled && styles.disabled, { backgroundColor: selected ? palette.accent : palette.surface, borderColor: palette.border }]}>
    <Text style={[styles.chipText, { color: selected ? palette.accentForeground : palette.foreground }]}>{label}</Text>
  </Pressable>
}

function MeetingCard({ meeting, onPress, userId }: { meeting: Meeting; onPress: () => void; userId?: string }) {
  const palette = usePalette()
  const organizer = meeting.organizerId === userId
  const response = userId ? meeting.responses[userId] : undefined
  const status = meeting.status === 'cancelled' ? 'Cancelled' :
    meeting.endedAt || Date.parse(meeting.endsAt) <= Date.now() ? 'Ended' : 'Scheduled'
  return <Pressable accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [styles.card, { backgroundColor: pressed ? palette.surfaceRaised : palette.surface, borderColor: palette.border }]}>
    <View style={styles.row}>
      <Text style={[styles.cardTitle, styles.flex, { color: palette.foreground }]}>{meeting.title}</Text>
      <Text style={[styles.badge, { color: status === 'Scheduled' ? palette.accent : palette.textSecondary, backgroundColor: palette.surfaceRaised }]}>{status}</Text>
    </View>
    <Text style={{ color: palette.textSecondary }}>{dateTimeLabel(meeting.startsAt)} – {timeLabel(meeting.endsAt)}</Text>
    <Text style={{ color: palette.textSecondary }}>
      {organizer ? 'You are organizing' : 'Invited by ' + meeting.organizerName} · {meeting.inviteeIds.length} invited
      {response ? ' · You: ' + response : ''}
    </Text>
  </Pressable>
}

function MeetingForm({ meeting, users, currentUserId, onClose, onSaved }: {
  meeting?: Meeting
  users: DMUser[]
  currentUserId?: string
  onClose: () => void
  onSaved: (meeting: Meeting) => void
}) {
  const palette = usePalette()
  const store = useMeetingsStore()
  const [title, setTitle] = useState(meeting?.title ?? '')
  const [description, setDescription] = useState(meeting?.description ?? '')
  const defaultStart = new Date(Date.now() + 5 * 60_000)
  const [startsAt, setStartsAt] = useState(meeting ? localDateTime(meeting.startsAt) : localDateTime(defaultStart.toISOString()))
  const [endsAt, setEndsAt] = useState(meeting
    ? localDateTime(meeting.endsAt)
    : localDateTime(new Date(defaultStart.getTime() + 30 * 60_000).toISOString()))
  const [inviteeIds, setInviteeIds] = useState(meeting?.inviteeIds ?? [])
  const [memberSearch, setMemberSearch] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const people = users.filter((user) => user.id !== currentUserId &&
    (user.name + ' ' + user.email).toLowerCase().includes(memberSearch.trim().toLowerCase()))

  async function submit() {
    const start = Date.parse(startsAt)
    const end = Date.parse(endsAt)
    if (!title.trim() || title.trim().length > 120) {
      setValidationError('Enter a meeting title between 1 and 120 characters.')
      return
    }
    if (description.length > 2000) {
      setValidationError('The description must be 2000 characters or fewer.')
      return
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      setValidationError('Choose valid start and end times, with the end after the start.')
      return
    }
    if (end <= Date.now()) {
      setValidationError('The meeting must end in the future.')
      return
    }
    if (end - start > 24 * 60 * 60_000) {
      setValidationError('Meetings can last at most 24 hours.')
      return
    }
    if (inviteeIds.length > 20) {
      setValidationError('Invite up to 20 workspace members.')
      return
    }
    setValidationError(null)
    const draft: MeetingDraft = {
      title: title.trim(),
      description: description.trim(),
      inviteeIds,
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
    }
    const saved = await store.save(draft, meeting)
    if (saved) onSaved(saved)
  }

  return <Modal visible transparent animationType="slide" onRequestClose={() => {
    if (!store.saving) onClose()
  }}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalShade}>
      <View style={[styles.formPanel, { backgroundColor: palette.background }]}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.formContent}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.foreground }]}>
            {meeting ? 'Edit meeting' : 'Schedule a meeting'}
          </Text>
          <Text style={{ color: palette.textSecondary }}>
            Times use your local timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
          </Text>
          <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} returnKeyType="next" />
          <Field label="Description" value={description} onChangeText={setDescription} maxLength={2000}
            multiline textAlignVertical="top" style={styles.descriptionInput} />
          <Field label="Starts (YYYY-MM-DDTHH:mm)" value={startsAt} onChangeText={setStartsAt}
            placeholder="2026-12-07T18:30" autoCapitalize="none" />
          <Field label="Ends (YYYY-MM-DDTHH:mm)" value={endsAt} onChangeText={setEndsAt}
            placeholder="2026-12-07T19:00" autoCapitalize="none" />
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.foreground }]}>Invite workspace members ({inviteeIds.length}/20)</Text>
            <TextInput value={memberSearch} onChangeText={setMemberSearch} placeholder="Search name or email"
              placeholderTextColor={palette.textSecondary} autoCapitalize="none"
              style={[styles.input, { color: palette.foreground, borderColor: palette.border, backgroundColor: palette.surface }]} />
            {users.length === 0 ? <Note text="Workspace members are not available yet. You can still schedule without invitees." /> : null}
            {users.length === 0 ?             <ActionButton label="Reload workspace members"
              onPress={() => ignoreFailure(useDMsStore.getState().fetchUsers())} /> : null}
            <View style={styles.choices}>
              {inviteeIds.map((id) => <Chip key={id}
                label={(users.find((user) => user.id === id)?.name ?? 'Invited member') + ' ×'}
                selected onPress={() => setInviteeIds((ids) => ids.filter((value) => value !== id))} />)}
            </View>
            <View style={styles.choices}>
              {people.filter((person) => !inviteeIds.includes(person.id)).slice(0, 20).map((person) =>
                <Chip key={person.id} label={'+ ' + person.name}
                  selected={false} disabled={inviteeIds.length >= 20 || store.saving}
                  onPress={() => setInviteeIds((ids) => [...ids, person.id])} />)}
            </View>
            {inviteeIds.length > 0 ? <Text style={{ color: palette.textSecondary }}>
              {inviteeIds.length} invitee{inviteeIds.length === 1 ? '' : 's'} selected.
            </Text> : null}
          </View>
          {validationError ? <Note text={validationError} error /> : null}
          {store.actionError ? <Note text={store.actionError} error /> : null}
          <View style={styles.choices}>
            <ActionButton label="Close" disabled={store.saving} onPress={onClose} />
            <ActionButton label={store.saving ? 'Saving…' : meeting ? 'Save changes' : 'Schedule'}
              disabled={store.saving} onPress={() => ignoreFailure(submit())} />
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>
}

function MeetingDetails({ meeting, users, userId, onEdit, onClose }: {
  meeting: Meeting
  users: DMUser[]
  userId?: string
  onEdit: () => void
  onClose: () => void
}) {
  const palette = usePalette()
  const store = useMeetingsStore()
  const organizer = meeting.organizerId === userId
  const open = meetingIsOpen(meeting, Date.now())
  const ownResponse = userId ? meeting.responses[userId] : undefined
  const nameOf = (id: string) => id === userId ? 'You' : users.find((user) => user.id === id)?.name ?? 'Workspace member'

  function cancel() {
    Alert.alert('Cancel meeting?', 'This cancels the invitation for everyone.', [
      { text: 'Keep meeting', style: 'cancel' },
      { text: 'Cancel meeting', style: 'destructive', onPress: () => ignoreFailure(store.cancel(meeting)) },
    ])
  }

  const responseSummary = responses.map(({ value }) => {
    const count = meeting.inviteeIds.filter((id) => meeting.responses[id] === value).length
    const noun = value === 'accepted' ? 'accepted' : value === 'tentative' ? 'tentative' : 'declined'
    return count + ' ' + noun
  }).join(' · ')

  return <ScrollView contentContainerStyle={styles.detailContent}>
    <ActionButton label="Back to meetings" onPress={onClose} />
    {store.detailLoading && store.selected?.id !== meeting.id ? <ActivityIndicator color={palette.accent} /> : null}
    {store.error ? <Note text={store.error} error /> : null}
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <Text accessibilityRole="header" style={[styles.detailTitle, { color: palette.foreground }]}>{meeting.title}</Text>
      <Text style={{ color: palette.textSecondary }}>{dateTimeLabel(meeting.startsAt)} – {dateTimeLabel(meeting.endsAt)}</Text>
      <Text style={{ color: palette.textSecondary }}>
        Your local time · Organized by {meeting.organizerName} · {meeting.inviteeIds.length} invited
      </Text>
      {meeting.description ? <Text selectable style={{ color: palette.foreground }}>{meeting.description}</Text> : null}
      {store.actionError ? <Note text={store.actionError} error /> : null}
      <View style={styles.choices}>
        {open && !store.call ? <ActionButton label={store.saving ? 'Joining…' : 'Join meeting'}
          disabled={store.saving} onPress={() => ignoreFailure(store.join(meeting.id))} /> : null}
        {organizer && open && Date.parse(meeting.startsAt) > Date.now() ? <ActionButton label="Edit meeting"
          disabled={store.saving} onPress={onEdit} /> : null}
        {organizer && open ? <ActionButton label="Cancel meeting" danger disabled={store.saving} onPress={cancel} /> : null}
        {meeting.status === 'cancelled' ? <Text style={{ color: palette.textSecondary }}>Cancelled</Text> : null}
        {(meeting.endedAt || Date.parse(meeting.endsAt) <= Date.now()) && meeting.status !== 'cancelled'
          ? <Text style={{ color: palette.textSecondary }}>Ended</Text> : null}
      </View>
      {!store.call && open ? <Note text="Camera and microphone start off. You can enable either after joining." /> : null}
      {!organizer && open ? <>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Your response</Text>
        <View style={styles.choices}>
          {responses.map(({ value, label }) => <Chip key={value} label={ownResponse === value
            ? value.charAt(0).toUpperCase() + value.slice(1) : label}
            selected={ownResponse === value} disabled={store.saving || ownResponse === value}
            onPress={() => ignoreFailure(store.respond(meeting.id, value))} />)}
        </View>
      </> : null}
      <View style={[styles.divider, { borderColor: palette.border }]} />
      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Attendees</Text>
      <Text style={{ color: palette.textSecondary }}>
        {responseSummary} · {meeting.inviteeIds.filter((id) => !meeting.responses[id]).length} no response
      </Text>
      <View style={styles.attendeeList}>
        <View style={styles.row}>
          <Text style={[styles.flex, { color: palette.foreground }]}>{organizer ? 'You' : meeting.organizerName}</Text>
          <Text style={[styles.attendeeRole, { color: palette.accent }]}>Organizer</Text>
        </View>
        {meeting.inviteeIds.map((id) => <View key={id} style={styles.row}>
          <Text style={[styles.flex, { color: palette.foreground }]}>{nameOf(id)}</Text>
          <Text style={{ color: palette.textSecondary }}>
            {meeting.responses[id] ? meeting.responses[id].charAt(0).toUpperCase() + meeting.responses[id].slice(1) : 'No response'}
          </Text>
        </View>)}
      </View>
    </View>
    {store.call?.meetingId === meeting.id ? <MeetingCallView call={store.call} onLeave={store.leave} /> : null}
  </ScrollView>
}

export function MeetingsScreen() {
  const palette = usePalette()
  const focused = useIsFocused()
  const token = useAuthStore((state) => state.token)
  const userId = useAuthStore((state) => state.user?.id)
  const members = useDMsStore((state) => state.users)
  const memberError = useDMsStore((state) => state.usersError)
  const meetingStore = useMeetingsStore()
  const [mode, setMode] = useState<DisplayMode>('list')
  const [week, setWeek] = useState(() => mondayOf(new Date()))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formMeeting, setFormMeeting] = useState<Meeting | 'new' | null>(null)
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week])
  const { load, loadCalendar, detail, leave } = meetingStore
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList, 'Meetings'>>()
  const requestedMeetingId = useRoute<RouteProp<MainTabParamList, 'Meetings'>>().params?.meetingId

  useEffect(() => {
    if (!requestedMeetingId) return
    setFormMeeting(null)
    setSelectedId(requestedMeetingId)
    navigation.setParams({ meetingId: undefined })
  }, [requestedMeetingId, navigation])

  useEffect(() => {
    if (!focused || !token) {
      if (!focused) leave()
      return
    }
    if (selectedId) {
      if (formMeeting) return
      detail(selectedId)
      const timer = setInterval(() => detail(selectedId), 15_000)
      return () => clearInterval(timer)
    }
    if (mode === 'calendar') {
      loadCalendar(week, addDays(week, 7))
    } else {
      load()
    }
  }, [focused, token, selectedId, formMeeting, mode, week, load, loadCalendar, detail, leave])

  useEffect(() => {
    if (focused && token && !members.length && !memberError) {
      useDMsStore.getState().fetchUsers().catch(() => undefined)
    }
  }, [focused, token, members.length, memberError])

  const selected = selectedId && meetingStore.selected?.id === selectedId ? meetingStore.selected : null
  const filteredWeek = (day: Date) => meetingStore.calendarItems
    .filter((meeting) => Date.parse(meeting.startsAt) < addDays(day, 1).getTime() && Date.parse(meeting.endsAt) > day.getTime())
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))

  function showMeeting(meeting: Meeting) {
    setSelectedId(meeting.id)
  }

  function returnToList() {
    setSelectedId(null)
    useMeetingsStore.setState({ selected: null, error: null })
  }

  const listHeader = <View style={styles.header}>
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.foreground }]}>Meetings</Text>
        <Text style={{ color: palette.textSecondary }}>Schedule and join workspace conversations.</Text>
      </View>
      <ActionButton label="Schedule" disabled={meetingStore.saving} onPress={() => {
        meetingStore.clearActionError()
        setFormMeeting('new')
      }} />
    </View>
    <View style={styles.choices}>
      <Chip label="List" selected={mode === 'list'} onPress={() => setMode('list')} />
      <Chip label="Calendar" selected={mode === 'calendar'} onPress={() => setMode('calendar')} />
    </View>
    {mode === 'list' ? <View style={styles.choices}>
      {listViews.map(({ value, label }) => <Chip key={value} label={label}
        selected={meetingStore.view === value} disabled={meetingStore.loading}
        onPress={() => ignoreFailure(meetingStore.load(value, 0))} />)}
    </View> : null}
    {memberError ? <View style={styles.row}>
      <Note text={memberError} error />
      <ActionButton label="Retry members" onPress={() => ignoreFailure(useDMsStore.getState().fetchUsers())} />
    </View> : null}
    {meetingStore.error ? <View style={styles.error}>
      <Note text={meetingStore.error} error />
      <ActionButton label="Retry meetings" onPress={() => {
        if (mode === 'calendar') ignoreFailure(meetingStore.loadCalendar(week, addDays(week, 7)))
        else ignoreFailure(meetingStore.load())
      }} />
    </View> : null}
    {meetingStore.calendarError && mode === 'calendar' ? <View style={styles.error}>
      <Note text={meetingStore.calendarError} error />
      <ActionButton label="Retry calendar" onPress={() => ignoreFailure(meetingStore.loadCalendar(week, addDays(week, 7)))} />
    </View> : null}
    {mode === 'calendar' ? <Text style={{ color: palette.textSecondary }}>
      {meetingStore.calendarLoading ? 'Loading calendar…' :
        !meetingStore.calendarError && !meetingStore.calendarItems.length ? 'No meetings this week.' : ''}
    </Text> : null}
    {meetingStore.actionError ? <View style={styles.error}>
      <Note text={meetingStore.actionError} error />
      <ActionButton label="Dismiss" onPress={meetingStore.clearActionError} />
    </View> : null}
  </View>

  if (selectedId) {
    return <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
      {!selected ? meetingStore.error
        ? <View style={styles.detailContent}><Note text={meetingStore.error} error />
          <ActionButton label="Retry meeting" onPress={() => ignoreFailure(meetingStore.detail(selectedId))} />
          <ActionButton label="Back to meetings" onPress={returnToList} /></View>
        : <ActivityIndicator color={palette.accent} accessibilityLabel="Loading meeting details" />
        : <MeetingDetails meeting={selected} users={members} userId={userId} onClose={returnToList}
          onEdit={() => { meetingStore.clearActionError(); setFormMeeting(selected) }} />}
      {formMeeting ? <MeetingForm meeting={formMeeting === 'new' ? undefined : formMeeting}
        users={members} currentUserId={userId} onClose={() => setFormMeeting(null)}
        onSaved={(saved) => { setFormMeeting(null); setSelectedId(saved.id) }} /> : null}
    </SafeAreaView>
  }

  const listEmpty = meetingStore.loading
    ? <ActivityIndicator color={palette.accent} />
    : !meetingStore.error ? <Note text={meetingStore.page ? 'No meetings on this page. Go back or change filters.' :
      'No meetings in this view. Schedule one or check upcoming invitations.'} /> : null
  return <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
    {mode === 'list' ? <FlatList
      data={meetingStore.items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <MeetingCard meeting={item} userId={userId} onPress={() => showMeeting(item)} />}
      contentContainerStyle={styles.list}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={listEmpty ?? undefined}
      ListFooterComponent={meetingStore.hasMore || meetingStore.page > 0 ? <View style={styles.pagination}>
        <ActionButton label="Previous" disabled={meetingStore.loading || meetingStore.page === 0}
          onPress={() => ignoreFailure(meetingStore.load(meetingStore.view, meetingStore.page - 1))} />
        <Text style={{ color: palette.textSecondary }}>Page {meetingStore.page + 1}</Text>
        <ActionButton label="Next" disabled={meetingStore.loading || !meetingStore.hasMore}
          onPress={() => ignoreFailure(meetingStore.load(meetingStore.view, meetingStore.page + 1))} />
      </View> : undefined}
      refreshControl={<RefreshControl refreshing={meetingStore.loading} onRefresh={() => ignoreFailure(meetingStore.load())} tintColor={palette.accent} />}
    /> : <FlatList
      data={weekDays}
      keyExtractor={(day) => day.toISOString()}
      contentContainerStyle={styles.list}
      ListHeaderComponent={<View>{listHeader}<View style={styles.weekControls}>
        <ActionButton label="Previous week" onPress={() => setWeek((value) => addDays(value, -7))} />
        <Text accessibilityLiveRegion="polite" style={{ color: palette.foreground, fontWeight: '700' }}>
          {week.toLocaleDateString([], { month: 'short', day: 'numeric' })} – {addDays(week, 6).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
        </Text>
        <ActionButton label="Next week" onPress={() => setWeek((value) => addDays(value, 7))} />
        <ActionButton label="This week" onPress={() => setWeek(mondayOf(new Date()))} />
      </View></View>}
      renderItem={({ item: day }) => {
        const meetings = filteredWeek(day)
        const today = sameDay(day, new Date())
        return <View style={[styles.dayGroup, { borderColor: palette.border }]}>
          <Text style={[styles.dayHeading, { color: today ? palette.accent : palette.foreground }]}>{dateLabel(day)}{today ? ' · Today' : ''}</Text>
          {meetings.length ? meetings.map((meeting) => <MeetingCard key={meeting.id} meeting={meeting}
            userId={userId} onPress={() => showMeeting(meeting)} />) :
            <Text style={{ color: palette.textSecondary }}>No meetings</Text>}
        </View>
      }}
      refreshControl={<RefreshControl refreshing={meetingStore.calendarLoading}
        onRefresh={() => ignoreFailure(meetingStore.loadCalendar(week, addDays(week, 7)))} tintColor={palette.accent} />}
    />}
    {formMeeting ? <MeetingForm meeting={formMeeting === 'new' ? undefined : formMeeting}
      users={members} currentUserId={userId} onClose={() => setFormMeeting(null)}
      onSaved={(saved) => { setFormMeeting(null); setSelectedId(saved.id) }} /> : null}
  </SafeAreaView>
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 32, gap: 12 },
  header: { gap: 12, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { fontSize: 24, fontWeight: '800' },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  detailTitle: { fontSize: 22, fontWeight: '800' },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  chipText: { fontWeight: '600' },
  disabled: { opacity: 0.55 },
  badge: { borderRadius: 20, fontSize: 12, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 9 },
  detailContent: { padding: 16, paddingBottom: 32, gap: 14 },
  attendeeList: { gap: 12 },
  attendeeRole: { fontWeight: '700' },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  error: { gap: 8, padding: 10, borderRadius: 10 },
  weekControls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12 },
  dayGroup: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 10 },
  dayHeading: { fontSize: 16, fontWeight: '700' },
  modalShade: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  formPanel: { maxHeight: '92%', borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  formContent: { padding: 20, paddingBottom: 32, gap: 14 },
  fieldGroup: { gap: 8 },
  label: { fontSize: 15, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 12 },
  descriptionInput: { minHeight: 90, paddingTop: 10 },
})
