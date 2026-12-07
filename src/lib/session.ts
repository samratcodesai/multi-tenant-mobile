const resets = new Set<() => void>()

/** Stores register here so signing out clears every user's cached data without import cycles. */
export function onSessionReset(reset: () => void) {
  resets.add(reset)
}

export function resetSessionData() {
  resets.forEach((reset) => reset())
}
