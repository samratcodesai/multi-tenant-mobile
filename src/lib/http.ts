import { z } from 'zod'
import { API_URL } from '../config'

export interface Result {
  ok: boolean
  message?: string
}

const errorBody = z.object({ message: z.union([z.string(), z.array(z.string())]) })

export function errorMessage(data: unknown, fallback = 'Something went wrong') {
  const parsed = errorBody.safeParse(data)
  return parsed.success ? [parsed.data.message].flat().join(', ') : fallback
}

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Hermes has no AbortSignal.timeout, so requests time out through their own controller.
export async function request(
  path: string,
  token: string | null,
  init: {
    method?: string
    body?: unknown
    form?: FormData
    timeoutMs?: number
    signal?: AbortSignal
  } = {},
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 15000)
  const abort = () => controller.abort()
  if (init.signal?.aborted) controller.abort()
  else init.signal?.addEventListener('abort', abort, { once: true })
  try {
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = 'Bearer ' + token
    if (init.body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(API_URL + path, {
      method: init.method ?? 'GET',
      headers,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      signal: controller.signal,
    })
    const text = await response.text()
    const data: unknown = text ? JSON.parse(text) : null
    if (!response.ok) throw new HttpError(response.status, errorMessage(data, 'Request failed (HTTP ' + response.status + ')'))
    return data
  } catch (error) {
    if (error instanceof HttpError) throw error
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The server took too long to respond. Please retry.')
    throw new Error('Could not reach the server. Please retry.')
  } finally {
    clearTimeout(timer)
    init.signal?.removeEventListener('abort', abort)
  }
}

export function query(params: Record<string, string | undefined>) {
  const parts = Object.entries(params)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value))
  return parts.length ? '?' + parts.join('&') : ''
}

export function failure(error: unknown, fallback = 'Something went wrong. Please retry.') {
  return error instanceof Error && !(error instanceof z.ZodError) ? error.message : fallback
}

// Hermes has no crypto.randomUUID; temp IDs only need to be unique, but the server expects a v4 shape.
export function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16)
    return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16)
  })
}
