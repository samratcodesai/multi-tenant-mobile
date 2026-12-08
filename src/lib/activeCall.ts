type CallKind = 'meeting' | 'chat'

const probes = new Map<CallKind, () => boolean>()

/** Lets the meeting and chat-call stores refuse a second call without importing each other. */
export function registerCallProbe(kind: CallKind, active: () => boolean) {
  probes.set(kind, active)
}

export function inOtherCall(kind: CallKind) {
  return [...probes].some(([other, active]) => other !== kind && active())
}
