import { create } from 'zustand'
import { z } from 'zod'
import { failure, query, request } from '../lib/http'
import type { Result } from '../lib/http'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

export const taskStatusSchema = z.enum(['todo', 'in_progress', 'done'])
const taskSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(120),
  description: z.string().max(2000),
  creatorId: z.string().uuid(),
  creatorName: z.string(),
  assigneeId: z.string().uuid().nullable(),
  assigneeName: z.string().nullable(),
  dueDate: z.iso.date().nullable(),
  status: taskStatusSchema,
  version: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).refine((task) => (task.assigneeId === null) === (task.assigneeName === null))
const pageSchema = z.object({ items: z.array(taskSchema).max(20), hasMore: z.boolean() })
const draftSchema = z.object({
  title: z.string().trim().min(1, 'Enter a task title.').max(120).refine((value) => !value.includes('\0'), 'Remove unsupported null characters.'),
  description: z.string().max(2000).refine((value) => !value.includes('\0'), 'Remove unsupported null characters.'),
  assigneeId: z.string().uuid().nullable(),
  dueDate: z.iso.date().nullable(),
}).refine((draft) => !draft.dueDate || !draft.dueDate.startsWith('0000'), 'Choose a valid due date.')

export type Task = z.infer<typeof taskSchema>
export type TaskStatus = z.infer<typeof taskStatusSchema>
export type TaskView = 'all' | 'created' | 'assigned'
export type TaskDraft = z.infer<typeof draftSchema>

interface TasksState {
  items: Task[]
  view: TaskView
  status: TaskStatus | 'all'
  page: number
  focusedId: string | null
  hasMore: boolean
  loading: boolean
  loaded: boolean
  error: string | null
  saving: boolean
  actionError: string | null
  setFilters: (view: TaskView, status: TaskStatus | 'all') => void
  setTarget: (id: string | null) => void
  load: (token: string, page?: number) => Promise<void>
  save: (token: string, draft: TaskDraft, task?: Task) => Promise<Result>
  changeStatus: (token: string, task: Task, status: TaskStatus) => Promise<Result>
  clearActionError: () => void
  reset: () => void
}

const initial = {
  items: [] as Task[],
  view: 'all' as TaskView,
  status: 'all' as TaskStatus | 'all',
  page: 0,
  focusedId: null,
  hasMore: false,
  loading: false,
  loaded: false,
  error: null,
  saving: false,
  actionError: null,
}
let session = 0
let generation = 0
let controller: AbortController | null = null

export const useTasksStore = create<TasksState>((set, get) => {
  async function write(token: string, task: Task | undefined, draft: TaskDraft | { status: TaskStatus }): Promise<Result> {
    if (useAuthStore.getState().token !== token) return { ok: false, message: 'Your session changed. Sign in again.' }
    if (get().saving) return { ok: false, message: 'Wait for the current task update to finish.' }
    if (task && 'title' in draft && task.creatorId !== useAuthStore.getState().user?.id) {
      return { ok: false, message: 'Only the task creator can edit task details.' }
    }
    const currentSession = session
    const active = () => currentSession === session && useAuthStore.getState().token === token
    set({ saving: true, actionError: null })
    try {
      const path = task
        ? '/tasks/' + task.id + ('status' in draft ? '/status' : '')
        : '/tasks'
      const body = task ? { ...draft, version: task.version } : draft
      const saved = taskSchema.parse(await request(path, token, {
        method: task ? 'PUT' : 'POST',
        body,
      }))
      if (task && saved.id !== task.id) throw new Error('Task response did not match the edited task.')
      if (!active()) return { ok: false, message: 'Your session changed. Refresh tasks before retrying.' }
      if (!task) {
        set({ view: 'all', status: 'all', page: 0, focusedId: null })
      }
      await get().load(token, task ? get().page : 0)
      return active() ? { ok: true } : { ok: false, message: 'Your session changed. Refresh tasks before retrying.' }
    } catch (error) {
      if (!active()) return { ok: false, message: 'Your session changed. Refresh tasks before retrying.' }
      const message = failure(error, 'Task update could not be confirmed. Refresh tasks before retrying.')
      set({ actionError: message })
      return { ok: false, message }
    } finally {
      if (active()) set({ saving: false })
    }
  }

  return {
    ...initial,
    setFilters: (view, status) => {
      if (get().view === view && get().status === status) return
      ++generation
      controller?.abort()
      set({ view, status, page: 0, items: [], hasMore: false, loading: false, loaded: false, error: null })
    },
    setTarget: (id) => {
      if (get().focusedId === id) return
      ++generation
      controller?.abort()
      set({ focusedId: id, items: [], page: 0, hasMore: false, loading: false, loaded: false, error: null })
    },
    clearActionError: () => set({ actionError: null }),
    reset: () => {
      ++session
      ++generation
      controller?.abort()
      controller = null
      set({ ...initial })
    },
    load: async (token, page = 0) => {
      if (useAuthStore.getState().token !== token) return
      controller?.abort()
      const abort = new AbortController()
      controller = abort
      const current = ++generation
      const currentSession = session
      const { view, status, focusedId } = get()
      const active = () => current === generation && currentSession === session &&
        useAuthStore.getState().token === token && !abort.signal.aborted
      set({ loading: true, loaded: false, error: null, items: [], hasMore: false, page: focusedId ? 0 : page })
      try {
        const path = focusedId
          ? '/tasks/' + encodeURIComponent(focusedId)
          : '/tasks' + query({ view, status, page: String(page) })
        const response = await request(path, token, { signal: abort.signal })
        const data = focusedId
          ? { items: [taskSchema.parse(response)], hasMore: false }
          : pageSchema.parse(response)
        const userId = useAuthStore.getState().user?.id
        if (data.items.some((task) => task.creatorId !== userId && task.assigneeId !== userId)) {
          throw new Error('Tasks response contains an inaccessible task.')
        }
        if (focusedId && data.items[0].id !== focusedId) throw new Error('Task response did not match the selected task.')
        if (!focusedId && data.items.some((task) =>
          (status !== 'all' && task.status !== status) ||
          (view === 'created' && task.creatorId !== userId) ||
          (view === 'assigned' && task.assigneeId !== userId))) {
          throw new Error('Tasks response did not match the filters.')
        }
        if (data.hasMore && data.items.length !== 20) throw new Error('Tasks pagination response was incomplete.')
        if (active()) set({ items: data.items, hasMore: data.hasMore, loaded: true, loading: false })
      } catch (error) {
        if (active()) set({ loading: false, error: failure(error, 'Tasks could not be loaded. Please retry.') })
      } finally {
        if (controller === abort) controller = null
      }
    },
    save: (token, draft, task) => {
      const parsed = draftSchema.safeParse(draft)
      if (!parsed.success) return Promise.resolve({ ok: false, message: parsed.error.issues[0]?.message ?? 'Check the task details.' })
      return write(token, task, parsed.data)
    },
    changeStatus: (token, task, status) => write(token, task, { status }),
  }
})

onSessionReset(() => useTasksStore.getState().reset())
