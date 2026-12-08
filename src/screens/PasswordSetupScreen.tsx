import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ActionButton, Field, Note } from '../components/FormControls'
import { parseSetupToken } from '../lib/setupToken'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'

type Props = NativeStackScreenProps<RootStackParamList, 'PasswordSetup'>

export function PasswordSetupScreen({ navigation, route }: Props) {
  const palette = usePalette()
  const setPassword = useAuthStore((state) => state.setPassword)
  const [invite, setInvite] = useState(route.params?.token ?? '')
  const [password, setPasswordValue] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    setInvite(route.params?.token ?? '')
    setPasswordValue('')
    setConfirmation('')
    setError('')
  }, [route.params?.token])

  useEffect(() => () => {
    controller.current?.abort()
    controller.current = null
  }, [])

  async function submit() {
    if (busy || controller.current) return
    const token = parseSetupToken(invite)
    if (!token) {
      setError('Paste a valid invitation link or setup token.')
      return
    }
    if (password.length < 6 || password.length > 72) {
      setError('Password must be between 6 and 72 characters.')
      return
    }
    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }

    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    const alreadySignedIn = !!useAuthStore.getState().token
    const result = await setPassword(token, password, request.signal)
    if (controller.current !== request || request.signal.aborted) return
    controller.current = null
    setBusy(false)
    if (result.ok && alreadySignedIn) navigation.reset({ index: 0, routes: [{ name: 'Main' }] })
    else if (!result.ok) setError(result.message ?? 'Password setup could not be confirmed. Try signing in before retrying.')
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: palette.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={[styles.title, { color: palette.foreground }]}>Set your password</Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              Activate your invited account to open your workspace. This invitation can only be used once.
            </Text>
            <Field
              label="Invitation link or setup token"
              value={invite}
              onChangeText={(value) => { setInvite(value); setError('') }}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              numberOfLines={2}
              maxLength={8192}
              placeholder="Paste your invitation link here"
            />
            <Field
              label="Password"
              value={password}
              onChangeText={(value) => { setPasswordValue(value); setError('') }}
              editable={!busy}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              maxLength={72}
            />
            <Field
              label="Confirm password"
              value={confirmation}
              onChangeText={(value) => { setConfirmation(value); setError('') }}
              editable={!busy}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              maxLength={72}
              onSubmitEditing={submit}
            />
            {error ? <Note text={error} error /> : null}
            <ActionButton label={busy ? 'Setting password...' : 'Set password and sign in'} disabled={busy} onPress={submit} />
            {busy ? <ActivityIndicator color={palette.accent} /> : null}
            <Note text="Choose 6–72 characters. Your invitation link expires after 24 hours." />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 20, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  subtitle: { fontSize: 15, lineHeight: 21 },
})
