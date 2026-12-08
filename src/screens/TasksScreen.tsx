import React, { useEffect, useLayoutEffect, useState } from 'react'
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
  View,
} from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ActionButton, Field, Note } from '../components/FormControls'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useTasksStore } from '../stores/tasksStore'
import type { Task, TaskDraft, TaskStatus, TaskView } from '../stores/tasksStore'
import { useIsFocused, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { usePalette } from '../theme'

const views: { value: TaskView; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'assigned', label: 'Assigned to me' },
  { value: 'created', label: 'Created by me' },
]
const statuses: { value: TaskStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'Any status' },
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
]

function today() {
  const date = new Date()
  return String(date.getFullYear()) + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
}

function formatDueDate(value: string) {
  return new Date(value + 'T12:00:00').toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
}

function TaskCard({ task, onPress }: { task: Task; onPress: () => void }) {
  const palette = usePalette()
  const userId = useAuthStore((state) => state.user?.id)
  const overdue = task.status !== 'done' && task.dueDate !== null && task.dueDate < today()
  const statusLabel = task.status === 'todo' ? 'To do' : task.status === 'in_progress' ? 'In progress' : 'Done'
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.taskCard, { backgroundColor: pressed ? palette.surfaceRaised : palette.surface, borderColor: palette.border }]}>
      <View style={styles.taskHeading}>
        <Text style={[styles.taskTitle, { color: palette.foreground }]}>{task.title}</Text>
        <Text style={[styles.statusBadge, {
          color: task.status === 'done' ? palette.accent : palette.foreground,
          backgroundColor: task.status === 'done' ? palette.accentSubtle : palette.surfaceRaised,
        }]}>{statusLabel}</Text>
      </View>
      {task.description ? <Text numberOfLines={3} style={{ color: palette.textSecondary }}>{task.description}</Text> : null}
      <Text style={[styles.taskMeta, { color: palette.textSecondary }]}>
        {task.creatorId === userId ? 'Created by you' : 'Created by ' + task.creatorName}
        {' · '}
        {task.assigneeId === userId ? 'Assigned to you' : task.assigneeName ? 'Assigned to ' + task.assigneeName : 'Unassigned'}
      </Text>
      {task.dueDate ? (
        <Text style={[styles.taskMeta, { color: overdue ? palette.danger : palette.textSecondary }]}>
          {overdue ? 'Overdue · ' : 'Due '}{formatDueDate(task.dueDate)}
        </Text>
      ) : null}
    </Pressable>
  )
}

function FilterChips<T extends string>({ values, selected, disabled, onSelect }: {
  values: { value: T; label: string }[]
  selected: T
  disabled: boolean
  onSelect: (value: T) => void
}) {
  const palette = usePalette()
  return (
    <View style={styles.choices}>
      {values.map((item) => {
        const active = item.value === selected
        return (
          <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: active, disabled }} disabled={disabled}
            onPress={() => onSelect(item.value)}
            style={[styles.chip, { backgroundColor: active ? palette.accent : palette.surface, borderColor: palette.border }]}>
            <Text style={[styles.chipText, { color: active ? palette.accentForeground : palette.foreground }]}>{item.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function TasksScreen() {
  const palette = usePalette()
  const focused = useIsFocused()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const token = useAuthStore((state) => state.token)
  const taskStore = useTasksStore()
  const { focusedId, view, status, page, load } = taskStore
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!focused || !token || focusedId) return
    const timer = setTimeout(() => load(token, page), 0)
    return () => clearTimeout(timer)
  }, [focused, token, focusedId, view, status, page, load])

  const empty = taskStore.loading
    ? <ActivityIndicator color={palette.accent} />
    : taskStore.loaded && !taskStore.items.length && !taskStore.error
      ? <Note text={taskStore.page ? 'No tasks on this page. Go back or change filters.' : 'No tasks match these filters yet.'} />
      : null
  const footer = taskStore.loaded
    ? <View style={styles.pagination}>
      <ActionButton label="Previous" disabled={taskStore.loading || taskStore.saving || taskStore.page === 0}
        onPress={() => token ? load(token, taskStore.page - 1) : undefined} />
      <Text style={{ color: palette.textSecondary }}>Page {taskStore.page + 1}</Text>
      <ActionButton label="Next" disabled={taskStore.loading || taskStore.saving || !taskStore.hasMore}
        onPress={() => token ? load(token, taskStore.page + 1) : undefined} />
    </View>
    : null

  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
      <FlatList
        data={taskStore.items}
        keyExtractor={(task) => task.id}
        renderItem={({ item }) => (
          <TaskCard task={item} onPress={() => navigation.navigate('TaskDetail', { taskId: item.id })} />
        )}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={taskStore.loading} onRefresh={() => token ? load(token, taskStore.page) : undefined} tintColor={palette.accent} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <View style={styles.flex}>
                <Text accessibilityRole="header" style={[styles.title, { color: palette.foreground }]}>Tasks</Text>
                <Text style={{ color: palette.textSecondary }}>Private to the creator and assignee.</Text>
              </View>
              <ActionButton label="New task" disabled={taskStore.saving} onPress={() => { taskStore.clearActionError(); setCreating(true) }} />
            </View>
            <FilterChips values={views} selected={taskStore.view} disabled={taskStore.saving}
              onSelect={(selectedView) => taskStore.setFilters(selectedView, taskStore.status)} />
            <FilterChips values={statuses} selected={taskStore.status} disabled={taskStore.saving}
              onSelect={(selectedStatus) => taskStore.setFilters(taskStore.view, selectedStatus)} />
            {taskStore.error ? (
              <View style={styles.error}>
                <Note text={taskStore.error} error />
                <ActionButton label="Retry tasks" disabled={taskStore.loading || !token}
                  onPress={() => token ? load(token, taskStore.page) : undefined} />
              </View>
            ) : null}
            {taskStore.actionError ? (
              <View style={styles.error}>
                <Note text={taskStore.actionError} error />
                <ActionButton label="Dismiss" onPress={taskStore.clearActionError} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={footer ?? undefined}
      />
      {creating ? <TaskFormModal onClose={() => setCreating(false)} /> : null}
    </SafeAreaView>
  )
}

export function TaskDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'TaskDetail'>) {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  const userId = useAuthStore((state) => state.user?.id)
  const { items, loading, loaded, error, saving, actionError, setTarget, load, changeStatus, clearActionError } = useTasksStore()
  const [editing, setEditing] = useState(false)
  const task = items.find((item) => item.id === route.params.taskId)

  useLayoutEffect(() => {
    navigation.setOptions({ title: task?.title ?? 'Task details' })
  }, [navigation, task?.title])
  useEffect(() => {
    setTarget(route.params.taskId)
    if (token) load(token)
    return () => setTarget(null)
  }, [route.params.taskId, token, setTarget, load])

  async function updateStatus(status: TaskStatus) {
    if (!task || !token || status === task.status) return
    const result = await changeStatus(token, task, status)
    if (!result.ok) Alert.alert('Task not updated', result.message ?? 'Task status could not be updated.')
  }

  return (
    <SafeAreaView edges={['bottom']} style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.detailContent}>
        {loading && !task ? <ActivityIndicator color={palette.accent} /> : null}
        {error ? <Note text={error} error /> : null}
        {loaded && !task && !error ? <Note text="This task is no longer available to you." error /> : null}
        {task ? (
          <View style={[styles.detailCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text accessibilityRole="header" style={[styles.detailTitle, { color: palette.foreground }]}>{task.title}</Text>
            {task.description ? <Text selectable style={[styles.description, { color: palette.foreground }]}>{task.description}</Text> : null}
            <Text style={{ color: palette.textSecondary }}>
              Created by {task.creatorId === userId ? 'you' : task.creatorName}
              {' · '}
              {task.assigneeId === userId ? 'Assigned to you' : task.assigneeName ? 'Assigned to ' + task.assigneeName : 'Unassigned'}
            </Text>
            {task.dueDate ? <Text style={{ color: task.status !== 'done' && task.dueDate < today() ? palette.danger : palette.textSecondary }}>
              {task.status !== 'done' && task.dueDate < today() ? 'Overdue · ' : 'Due '}{formatDueDate(task.dueDate)}
            </Text> : <Text style={{ color: palette.textSecondary }}>No due date</Text>}
            <Text style={[styles.sectionLabel, { color: palette.foreground }]}>Status</Text>
            <FilterChips values={statuses.filter((item) => item.value !== 'all') as { value: TaskStatus; label: string }[]}
              selected={task.status} disabled={saving} onSelect={updateStatus} />
            {task.creatorId === userId ? (
              <ActionButton label="Edit task details" disabled={saving} onPress={() => { clearActionError(); setEditing(true) }} />
            ) : <Note text="Only the creator can change task details. Either participant can update status." />}
            {actionError ? <Note text={actionError} error /> : null}
            {saving ? <Note text="Saving task..." /> : null}
          </View>
        ) : null}
      </ScrollView>
      {editing && task ? <TaskFormModal task={task} onClose={() => setEditing(false)} /> : null}
    </SafeAreaView>
  )
}

function TaskFormModal({ task, onClose }: { task?: Task; onClose: () => void }) {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  const me = useAuthStore((state) => state.user)
  const users = useDMsStore((state) => state.users)
  const usersError = useDMsStore((state) => state.usersError)
  const { saving, actionError, save } = useTasksStore()
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '')
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? '')
  const [peopleLoading, setPeopleLoading] = useState(false)
  const [peopleError, setPeopleError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) return
    let active = true
    setPeopleLoading(true)
    setPeopleError(null)
    useDMsStore.getState().fetchUsers().then(() => {
      if (!active) return
      const currentError = useDMsStore.getState().usersError
      setPeopleError(currentError)
      setPeopleLoading(false)
    })
    return () => { active = false }
  }, [token, retry])

  async function submit() {
    if (!token || saving || peopleLoading || peopleError) return
    const draft: TaskDraft = {
      title: title.trim(),
      description,
      dueDate: dueDate.trim() || null,
      assigneeId: assigneeId || null,
    }
    setError('')
    const result = await save(token, draft, task)
    if (result.ok) onClose()
    else setError(result.message ?? 'Task could not be saved.')
  }

  const assignedUserExists = users.some((person) => person.id === task?.assigneeId)
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!saving) onClose() }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.modalBackdrop, { backgroundColor: palette.overlay }]}>
        <ScrollView style={[styles.modal, { backgroundColor: palette.surface }]} contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
          <Text style={[styles.modalTitle, { color: palette.foreground }]}>{task ? 'Edit task' : 'New task'}</Text>
          <Note text="Only you and the assignee can see this task. Only the creator can edit details; either participant can change its status." />
          <Field label="Title" value={title} onChangeText={setTitle} editable={!saving} maxLength={120} />
          <Field label="Description" value={description} onChangeText={setDescription} editable={!saving} maxLength={2000}
            multiline numberOfLines={4} style={styles.descriptionField} />
          <Field label="Due date (YYYY-MM-DD)" value={dueDate} onChangeText={setDueDate} editable={!saving}
            autoCapitalize="none" keyboardType="numbers-and-punctuation" maxLength={10} placeholder="Optional" />
          <Text style={[styles.sectionLabel, { color: palette.foreground }]}>Assign to</Text>
          {peopleLoading ? <Note text="Loading workspace members..." /> : null}
          {peopleError || usersError ? (
            <View style={styles.error}>
              <Note text={peopleError ?? usersError ?? 'Members could not be loaded.'} error />
              <ActionButton label="Retry members" disabled={peopleLoading || saving} onPress={() => setRetry((value) => value + 1)} />
            </View>
          ) : (
            <View style={styles.choices}>
              {[{ id: '', name: 'Unassigned' },
                ...(task?.assigneeId && !assignedUserExists ? [{ id: task.assigneeId, name: (task.assigneeName ?? 'Previous assignee') + ' (previous)' }] : []),
                ...users.map((person) => ({ id: person.id, name: person.id === me?.id ? person.name + ' (you)' : person.name })),
              ].map((person) => {
                const active = person.id === assigneeId
                return (
                  <Pressable key={person.id || 'unassigned'} accessibilityRole="button" accessibilityState={{ selected: active, disabled: saving }}
                    disabled={saving} onPress={() => setAssigneeId(person.id)}
                    style={[styles.chip, { backgroundColor: active ? palette.accent : palette.surface, borderColor: palette.border }]}>
                    <Text style={[styles.chipText, { color: active ? palette.accentForeground : palette.foreground }]}>{person.name}</Text>
                  </Pressable>
                )
              })}
            </View>
          )}
          {error || actionError ? <Note text={error || actionError || ''} error /> : null}
          <View style={styles.modalActions}>
            <ActionButton label="Cancel" disabled={saving} onPress={onClose} />
            <ActionButton label={saving ? 'Saving...' : task ? 'Save changes' : 'Create task'}
              disabled={saving || peopleLoading || !!peopleError || !!usersError || !token} onPress={submit} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 32, gap: 12 },
  header: { gap: 14, marginBottom: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 24, fontWeight: '800' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12 },
  chipText: { fontWeight: '600' },
  taskCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, gap: 8, marginBottom: 10 },
  taskHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  taskTitle: { flex: 1, fontSize: 16, fontWeight: '700' },
  statusBadge: { overflow: 'hidden', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  taskMeta: { fontSize: 12 },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 8 },
  error: { gap: 8 },
  detailContent: { flexGrow: 1, padding: 16 },
  detailCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 16, gap: 14 },
  detailTitle: { fontSize: 22, fontWeight: '800' },
  description: { fontSize: 15, lineHeight: 22 },
  sectionLabel: { fontSize: 15, fontWeight: '700' },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: 16 },
  modal: { maxHeight: '90%', borderRadius: 16 },
  modalContent: { padding: 18, gap: 12 },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  descriptionField: { minHeight: 100, textAlignVertical: 'top', paddingTop: 10 },
  modalActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, paddingTop: 4 },
})
