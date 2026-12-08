import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useTasksStore } from '../src/stores/tasksStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const userId = '00000000-0000-4000-8000-000000000001'
const task = (extra: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-8000-000000000002',
  title: 'Review release notes',
  description: 'Check the mobile rollout.',
  creatorId: userId,
  creatorName: 'Taylor',
  assigneeId: null,
  assigneeName: null,
  dueDate: '2026-12-10',
  status: 'todo' as const,
  version: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...extra,
})

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({
    token: 'tasks-session',
    user: { id: userId, name: 'Taylor', email: 'taylor@example.test', orgId: 'org-a', role: 'member' },
  })
  useTasksStore.getState().reset()
})

afterEach(() => useAuthStore.getState().logout())

test('loads only the requested private-task filter page with bearer authorization', async () => {
  http.mockResolvedValueOnce({ items: [task()], hasMore: false })
  await useTasksStore.getState().load('tasks-session')
  expect(http).toHaveBeenCalledWith('/tasks?view=all&status=all&page=0', 'tasks-session', {
    signal: expect.any(AbortSignal),
  })
  expect(useTasksStore.getState()).toMatchObject({ items: [task()], loaded: true, error: null })
})

test('rejects task list results belonging to another workspace member', async () => {
  http.mockResolvedValueOnce({
    items: [task({ creatorId: '00000000-0000-4000-8000-000000000003', creatorName: 'Other' })],
    hasMore: false,
  })
  await useTasksStore.getState().load('tasks-session')
  expect(useTasksStore.getState()).toMatchObject({ items: [], loaded: false, loading: false })
  expect(useTasksStore.getState().error).toBe('Tasks response contains an inaccessible task.')
})

test('creates a private task and refreshes the list after the server confirms it', async () => {
  http.mockResolvedValueOnce(task()).mockResolvedValueOnce({ items: [task()], hasMore: false })
  expect(await useTasksStore.getState().save('tasks-session', {
    title: 'Review release notes',
    description: 'Check the mobile rollout.',
    assigneeId: null,
    dueDate: '2026-12-10',
  })).toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(1, '/tasks', 'tasks-session', {
    method: 'POST',
    body: {
      title: 'Review release notes',
      description: 'Check the mobile rollout.',
      assigneeId: null,
      dueDate: '2026-12-10',
    },
  })
  expect(useTasksStore.getState().items).toEqual([task()])
})

test('updates a participant status using its version and reloads the detail', async () => {
  const updated = task({ status: 'done', version: 2 })
  useTasksStore.getState().setTarget(task().id)
  useTasksStore.setState({ items: [task()] })
  http.mockResolvedValueOnce(updated).mockResolvedValueOnce(updated)
  expect(await useTasksStore.getState().changeStatus('tasks-session', task(), 'done')).toEqual({ ok: true })
  expect(http).toHaveBeenNthCalledWith(1, '/tasks/' + task().id + '/status', 'tasks-session', {
    method: 'PUT',
    body: { status: 'done', version: 1 },
  })
  expect(http).toHaveBeenNthCalledWith(2, '/tasks/' + task().id, 'tasks-session', {
    signal: expect.any(AbortSignal),
  })
  expect(useTasksStore.getState().items).toEqual([updated])
})

test('does not apply an in-flight task response after session reset', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const pending = useTasksStore.getState().load('tasks-session')
  useAuthStore.getState().logout()
  finish({ items: [task()], hasMore: false })
  await pending
  expect(useTasksStore.getState()).toMatchObject({ items: [], loading: false, loaded: false })
})
