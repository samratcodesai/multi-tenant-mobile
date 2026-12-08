import React, { useEffect, useState } from 'react'
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native'
import { errorCodes, isErrorWithCode, pick, types } from '@react-native-documents/picker'
import { ActionButton, Field, Note } from '../components/FormControls'
import { API_URL } from '../config'
import { failure } from '../lib/http'
import type { Result } from '../lib/http'
import { useAuthStore } from '../stores/authStore'
import { useOrgStore } from '../stores/orgStore'
import { usePalette } from '../theme'

const MAX_LOGO_SIZE = 2 * 1024 * 1024
const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
type LogoFile = { uri: string; name: string; type: string; size: number }

export function OrganizationSettingsScreen() {
  const palette = usePalette()
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const org = useOrgStore((state) => state.org)
  const loading = useOrgStore((state) => state.loading)
  const saving = useOrgStore((state) => state.saving)
  const error = useOrgStore((state) => state.error)
  const fetchOrg = useOrgStore((state) => state.fetchOrg)
  const updateOrg = useOrgStore((state) => state.updateOrg)
  const orgName = org?.name
  const [name, setName] = useState(org?.name ?? '')
  const [logo, setLogo] = useState<LogoFile | null>(null)
  const [removeLogo, setRemoveLogo] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  useEffect(() => {
    if (!org && !loading && !error) void fetchOrg()
  }, [org, loading, error, fetchOrg])

  useEffect(() => {
    if (orgName !== undefined) setName(orgName)
  }, [orgName])

  if (!user || user.role !== 'owner') {
    return <View style={[styles.content, { backgroundColor: palette.background }]}><Note text="Only workspace owners can change organization settings." /></View>
  }
  const userId = user.id

  async function chooseLogo() {
    const currentToken = useAuthStore.getState().token
    try {
      const [file] = await pick({ type: [types.images] })
      if (currentToken !== useAuthStore.getState().token) return
      if (!file.uri || !file.type || !file.size || file.size > MAX_LOGO_SIZE || !LOGO_TYPES.includes(file.type)) {
        throw new Error('Choose a JPEG, PNG or WebP image up to 2 MB.')
      }
      setLogo({ uri: file.uri, name: file.name ?? 'workspace-logo', type: file.type, size: file.size })
      setRemoveLogo(false)
      setResult(null)
    } catch (selectionError) {
      if (isErrorWithCode(selectionError) && selectionError.code === errorCodes.OPERATION_CANCELED) return
      setResult({ ok: false, message: failure(selectionError, 'Logo selection failed.') })
    }
  }

  async function save() {
    if (!org || saving) return
    setResult(null)
    const currentToken = useAuthStore.getState().token
    const response = await updateOrg({
      ...(name.trim() !== org.name ? { name } : {}),
      ...(logo ? { logo } : {}),
      ...(!logo && removeLogo ? { removeLogo: true } : {}),
    })
    if (currentToken !== useAuthStore.getState().token || userId !== useAuthStore.getState().user?.id) return
    if (response.ok) {
      setLogo(null)
      setRemoveLogo(false)
      setName(useOrgStore.getState().org?.name ?? name.trim())
      setResult({ ok: true, message: 'Organization saved.' })
    } else {
      setResult(response)
    }
  }

  const changed = !!org && (name.trim() !== org.name || !!logo || removeLogo)
  const logoUri = logo?.uri ?? (removeLogo || !org?.logoUrl ? null : API_URL + org.logoUrl)

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: palette.background }} contentContainerStyle={styles.content}>
      {loading && !org && <Note text="Loading organization settings..." />}
      {error && (
        <View style={styles.section}>
          <Note text={error} error />
          <ActionButton label={loading ? 'Retrying...' : 'Retry'} disabled={loading} onPress={() => void fetchOrg()} />
        </View>
      )}
      {org && (
        <>
          <Field label="Organization name" value={name} onChangeText={setName} editable={!saving} maxLength={80} />
          <View style={[styles.logo, { backgroundColor: palette.surfaceRaised, borderColor: palette.border }]}>
            {logoUri && token ? (
              <Image accessibilityLabel="Organization logo preview" source={{ uri: logoUri, headers: logo ? undefined : { Authorization: 'Bearer ' + token } }}
                style={styles.image} resizeMode="cover" />
            ) : (
              <Text style={[styles.fallback, { color: palette.accent }]}>{(org.name.trim().slice(0, 2) || '?').toUpperCase()}</Text>
            )}
          </View>
          <Note text="JPEG, PNG or WebP, up to 2 MB. Saved as a 256px square." />
          <ActionButton label="Choose organization logo" disabled={saving} onPress={chooseLogo} />
          {logo && <ActionButton label="Cancel logo preview" disabled={saving} onPress={() => setLogo(null)} />}
          {org.logoUrl && (
            <ActionButton
              label={removeLogo ? 'Keep current logo' : 'Remove logo'}
              disabled={saving}
              onPress={() => { setLogo(null); setRemoveLogo((value) => !value) }}
            />
          )}
          {removeLogo && !logo && <Note text="The logo will be removed when you save." />}
          <ActionButton label={saving ? 'Saving...' : 'Save organization'} disabled={saving || !changed} onPress={save} />
          {result && <Note text={result.message ?? (result.ok ? 'Organization saved.' : 'The update could not be confirmed.')} error={!result.ok} />}
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: 16, paddingBottom: 40, gap: 12 },
  section: { gap: 10 },
  logo: { width: 88, height: 88, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  fallback: { fontSize: 24, fontWeight: '700' },
})
