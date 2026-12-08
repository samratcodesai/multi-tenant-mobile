import React, { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { ActionButton, Field, Note } from '../components/FormControls'
import type { Result } from '../lib/http'
import { MAX_STATUS_MESSAGE_LENGTH, presenceLabels } from '../lib/presence'
import { choices, useStatusStore } from '../stores/statusStore'

const expiryLabels = { keep: 'Keep current expiry', never: 'Never', halfHour: '30 minutes', hour: '1 hour', today: 'Today', week: 'This week' }
type Expiry = keyof typeof expiryLabels
function expiryTime(choice: Expiry, previous: string | null, now = new Date()) {
  if (choice === 'keep') return previous
  if (choice === 'never') return null
  if (choice === 'today' || choice === 'week') {
    const days = choice === 'today' ? 1 : (8 - now.getDay()) % 7 || 7
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toISOString()
  }
  return new Date(now.getTime() + (choice === 'hour' ? 60 : 30) * 60000).toISOString()
}

export function StatusScreen() {
  const { own, saving, save } = useStatusStore()
  const [draft, setDraft] = useState<{ message: string; expiry: Expiry; previous: string | null } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  async function submit(change: Parameters<typeof save>[0]) {
    setResult(null)
    const saved = await save(change)
    setResult(saved.ok ? { ok: true, message: 'Status saved.' } : saved)
    if (saved.ok && 'message' in change) setDraft(null)
  }
  if (!own) return <View style={styles.content}><Note text="Waiting for your status. Check your connection." /></View>
  const labels = { ...presenceLabels, appear_offline: 'Appear offline' }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Note text={'Current status: ' + labels[own.status]} />
    <ActionButton label={(own.choice === null ? 'Selected: ' : '') + 'Automatic'} disabled={saving} onPress={() => submit({ status: null })} />
    {choices.map((item) => <ActionButton key={item} label={(own.choice === item ? 'Selected: ' : '') + labels[item]}
      disabled={saving} onPress={() => submit({ status: item })} />)}
    {draft ? <>
      <Field label="Status message" maxLength={MAX_STATUS_MESSAGE_LENGTH} value={draft.message}
        onChangeText={(message) => setDraft({ ...draft, message })} editable={!saving} />
      <Note text="Clear this message after:" />
      {(Object.keys(expiryLabels) as Expiry[]).filter((item) => item !== 'keep' || draft.previous).map((item) =>
        <ActionButton key={item} label={(draft.expiry === item ? 'Selected: ' : '') + expiryLabels[item]}
          disabled={saving || !draft.message.trim()} onPress={() => setDraft({ ...draft, expiry: item })} />)}
      <ActionButton label="Save message" disabled={saving} onPress={() => {
        const message = draft.message.trim()
        submit(message ? { message, expiresAt: expiryTime(draft.expiry, draft.previous) } : { message: null })
      }} />
      <ActionButton label="Cancel" disabled={saving} onPress={() => setDraft(null)} />
    </> : <>
      <Note text={own.message ? 'Status message: ' + own.message : 'No status message.'} />
      <ActionButton label="Edit status message" disabled={saving} onPress={() => {
        setResult(null); setDraft({ message: own.message ?? '', expiry: own.expiresAt ? 'keep' : 'never', previous: own.expiresAt })
      }} />
      {own.message && <ActionButton label="Clear message" disabled={saving} onPress={() => submit({ message: null })} />}
    </>}
    {result?.message && <Note text={result.message} error={!result.ok} />}
  </ScrollView>
}

const styles = StyleSheet.create({ content: { padding: 16, paddingBottom: 40, gap: 10 } })
