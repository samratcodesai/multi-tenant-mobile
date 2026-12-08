import React, { useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>

export function LoginScreen({ navigation }: Props) {
  const palette = usePalette()
  const login = useAuthStore((state) => state.login)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (busy) return
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    if (!password) {
      setError('Enter your password.')
      return
    }
    setBusy(true)
    setError(null)
    const result = await login(email, password)
    setBusy(false)
    if (!result.ok) setError(result.message ?? 'Sign in failed.')
  }

  const input = [styles.input, { color: palette.foreground, backgroundColor: palette.surface, borderColor: palette.border }]
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: palette.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.logo, { backgroundColor: palette.accent }]}>
            <Text style={[styles.logoText, { color: palette.accentForeground }]}>MT</Text>
          </View>
          <Text style={[styles.title, { color: palette.foreground }]}>Sign in to your workspace</Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>Use the email and password from your invitation.</Text>

          <Text style={[styles.label, { color: palette.foreground }]}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            style={input}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="you@company.com"
            placeholderTextColor={palette.textSecondary}
            accessibilityLabel="Email"
            returnKeyType="next"
          />
          <Text style={[styles.label, { color: palette.foreground }]}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            style={input}
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            accessibilityLabel="Password"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {error && (
            <Text accessibilityRole="alert" style={[styles.error, { color: palette.danger }]}>
              {error}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={submit}
            style={[styles.button, { backgroundColor: palette.accent, opacity: busy ? 0.7 : 1 }]}
          >
            {busy ? (
              <ActivityIndicator color={palette.accentForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: palette.accentForeground }]}>Sign in</Text>
            )}
          </Pressable>
          <Text style={[styles.hint, { color: palette.textSecondary }]}>
            New here? Ask your workspace admin for an invitation, then set your password from the invite link.
          </Text>
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate('PasswordSetup')}>
            <Text style={[styles.link, { color: palette.accent }]}>Have an invitation? Set up your password</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 24, paddingTop: 48, flexGrow: 1 },
  logo: { width: 56, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  logoText: { fontSize: 22, fontWeight: '800' },
  title: { fontSize: 26, fontWeight: '800' },
  subtitle: { fontSize: 15, marginTop: 6, marginBottom: 24 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6, marginTop: 12 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, height: 48, fontSize: 16 },
  error: { marginTop: 14, fontSize: 14 },
  button: { height: 50, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  buttonText: { fontSize: 16, fontWeight: '700' },
  hint: { marginTop: 20, fontSize: 13, textAlign: 'center' },
  link: { marginTop: 18, fontSize: 14, fontWeight: '700', textAlign: 'center' },
})
