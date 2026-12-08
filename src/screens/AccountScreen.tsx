import React, { useState } from 'react'
import { Alert, ScrollView, StyleSheet } from 'react-native'
import { errorCodes, isErrorWithCode, pick, types } from '@react-native-documents/picker'
import { ActionButton, Field, Note } from '../components/FormControls'
import { Avatar } from '../components/Avatar'
import { failure } from '../lib/http'
import type { Result } from '../lib/http'
import { useAuthStore } from '../stores/authStore'

export function AccountScreen() {
  const { user, changeAccount, savingAccount } = useAuthStore()
  const [name, setName] = useState(user?.name ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [result, setResult] = useState<Result | null>(null)

  async function save(change: Parameters<typeof changeAccount>[0], message: string) {
    setResult(null)
    const saved = await changeAccount(change)
    if (useAuthStore.getState().user?.id !== user?.id) return
    if (saved.ok && change.kind === 'password') { setCurrent(''); setNext('') }
    setResult(saved.ok ? { ok: true, message } : saved)
  }

  async function upload() {
    const token = useAuthStore.getState().token
    try {
      const [file] = await pick({ type: [types.images] })
      if (token !== useAuthStore.getState().token) return
      if (!file.type || !file.size) throw new Error('Could not verify the image type or size.')
      await save({ kind: 'avatar', file: { uri: file.uri, name: file.name ?? 'photo', type: file.type, size: file.size } }, 'Photo updated.')
    } catch (error) {
      if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return
      setResult({ ok: false, message: failure(error, 'Photo selection failed.') })
    }
  }

  if (!user) return null
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Avatar name={user.name} imageUrl={user.avatarUrl} size={72} />
    <Note text={user.email + ' (managed by your organization)'} />
    <ActionButton label="Choose profile photo" disabled={savingAccount} onPress={upload} />
    {user.avatarUrl && <ActionButton label="Remove profile photo" disabled={savingAccount}
      onPress={() => save({ kind: 'avatar' }, 'Photo removed.')} />}
    {user.role === 'owner' ? <>
      <Field label="Full name" value={name} onChangeText={setName} editable={!savingAccount} autoComplete="name" />
      <ActionButton label="Save name" disabled={savingAccount || name.trim() === user.name} onPress={() => save({ kind: 'name', name }, 'Name updated.')} />
    </> : <Note text={user.name + ' (name managed by your organization)'} />}
    <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
    <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
    <ActionButton label="Change password" disabled={savingAccount} onPress={() => save({ kind: 'password', currentPassword: current, newPassword: next }, 'Password updated.')} />
    {result?.message && <Note text={result.message} error={!result.ok} />}
    <ActionButton label="Delete account" danger disabled={savingAccount}
      onPress={() => Alert.alert('Permanently delete your account?', 'Your messages will remain in the workspace. This cannot be undone.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => {
          if (useAuthStore.getState().user?.id === user.id) save({ kind: 'delete' }, 'Account deleted.')
        } },
      ], { cancelable: true })} />
  </ScrollView>
}

const styles = StyleSheet.create({ content: { padding: 16, paddingBottom: 40, gap: 12 } })
