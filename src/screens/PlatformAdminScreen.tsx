import React, { useEffect, useState } from 'react'
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import { ActionButton, Field, Note } from '../components/FormControls'
import { WEB_APP_URL } from '../config'
import { useAuthStore } from '../stores/authStore'
import type { PlatformOrganization } from '../stores/platformAdminStore'
import { usePlatformAdminStore } from '../stores/platformAdminStore'
import { usePalette } from '../theme'

export function PlatformAdminScreen({ token, onOpenOrganization }: {
  token: string
  onOpenOrganization: (organizationId: string) => void
}) {
  const palette = usePalette()
  const organizations = usePlatformAdminStore((state) => state.organizations)
  const loading = usePlatformAdminStore((state) => state.loading)
  const error = usePlatformAdminStore((state) => state.error)
  const needsLogin = usePlatformAdminStore((state) => state.needsLogin)
  const load = usePlatformAdminStore((state) => state.load)
  const logout = useAuthStore((state) => state.logout)
  const [adding, setAdding] = useState(false)

  useEffect(() => { load(token) }, [load, token])

  function finishCreate(created: boolean) {
    setAdding(false)
    if (created) load(token)
  }

  return (
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, { color: palette.foreground }]}>Platform Admin</Text>
        <Text style={[styles.description, { color: palette.textSecondary }]}>Manage organizations and owner invitations. Member tools expose account details only.</Text>
        <ActionButton label="Sign out" onPress={logout} />
        {needsLogin ? <Note text="Platform admin access is required. Sign in again." error /> : null}
        <View style={styles.toolbar}>
          <ActionButton label={loading ? 'Refreshing...' : 'Refresh'} disabled={loading} onPress={() => load(token)} />
          <ActionButton label="Add organization" disabled={needsLogin} onPress={() => setAdding(true)} />
        </View>
        {error ? <View style={styles.section}><Note text={error} error /><ActionButton label="Retry" disabled={loading} onPress={() => load(token)} /></View> : null}
        {loading && organizations.length === 0 ? <Note text="Loading organizations..." /> : null}
        {!loading && !error && !organizations.length ? <Note text="No organizations yet. Add one to get started." /> : null}
        {organizations.map((organization) => (
          <OrganizationCard key={organization.id} organization={organization} onPress={() => onOpenOrganization(organization.id)} />
        ))}
        <Note text="Member counts include pending and deactivated accounts. Messages, direct messages, files, tasks and meetings are not available in platform administration." />
      </ScrollView>
      {adding ? <CreateOrganizationModal token={token} onClose={finishCreate} /> : null}
    </View>
  )
}

function OrganizationCard({ organization, onPress }: { organization: PlatformOrganization; onPress: () => void }) {
  const palette = usePalette()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Open organization ' + organization.name}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: palette.surface, borderColor: palette.border, opacity: pressed ? 0.75 : 1 }]}
    >
      <Text style={[styles.cardTitle, { color: palette.foreground }]}>{organization.name}</Text>
      <Text style={{ color: palette.textSecondary }}>Created {new Date(organization.createdAt).toLocaleDateString()}</Text>
      <Text style={{ color: palette.textSecondary }}>Members: {organization.memberCount.toLocaleString()}</Text>
    </Pressable>
  )
}

function CreateOrganizationModal({ token, onClose }: { token: string; onClose: (created: boolean) => void }) {
  const palette = usePalette()
  const creating = usePlatformAdminStore((state) => state.creating)
  const createOrganization = usePlatformAdminStore((state) => state.createOrganization)
  const [name, setName] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [principalEmail, setPrincipalEmail] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [error, setError] = useState('')
  const [shareError, setShareError] = useState('')

  async function submit() {
    setError('')
    const result = await createOrganization(token, name, principalEmail, ownerName)
    if (!result.ok) {
      setError(result.message ?? 'Organization could not be created.')
      return
    }
    setSetupToken(result.setupToken ?? '')
  }

  async function shareLink() {
    const url = WEB_APP_URL + '/set-password?token=' + encodeURIComponent(setupToken)
    const appUrl = 'multitenant://set-password?token=' + encodeURIComponent(setupToken)
    setShareError('')
    try {
      await Share.share({ message: 'Set your password in the browser:\n' + url + '\n\nOpen directly in the mobile app (if installed):\n' + appUrl })
    } catch {
      setShareError('The share sheet could not be opened. You can select and copy the setup link.')
    }
  }

  const inviteUrl = WEB_APP_URL + '/set-password?token=' + encodeURIComponent(setupToken)
  const appInviteUrl = 'multitenant://set-password?token=' + encodeURIComponent(setupToken)

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => { if (!creating) onClose(!!setupToken) }}>
      <View style={[styles.modalBackdrop, { backgroundColor: palette.overlay }]}>
        <ScrollView keyboardShouldPersistTaps="handled" style={[styles.modal, { backgroundColor: palette.surface }]} contentContainerStyle={styles.modalContent}>
          <Text style={[styles.modalTitle, { color: palette.foreground }]}>{setupToken ? 'Owner setup link' : 'Add organization'}</Text>
          {error ? <Note text={error} error /> : null}
          {setupToken ? (
            <>
              <Note text="Organization created. Share this one-time setup link with the owner." />
              <Note text="The link expires in 24 hours and can be used once. No email is sent automatically." />
              <Text accessibilityLabel="Owner setup link" selectable style={[styles.link, { color: palette.accent }]}>{inviteUrl}</Text>
              <Text accessibilityLabel="Mobile app setup link" selectable style={[styles.link, { color: palette.accent }]}>{appInviteUrl}</Text>
              <ActionButton label="Share setup link" onPress={() => shareLink()} />
              {shareError ? <Note text={shareError} error /> : null}
              <ActionButton label="Done" onPress={() => onClose(true)} />
            </>
          ) : (
            <>
              <Field label="Organization name" value={name} onChangeText={setName} editable={!creating} autoCapitalize="words" maxLength={200} />
              <Field label="Owner full name" value={ownerName} onChangeText={setOwnerName} editable={!creating} autoComplete="name" />
              <Field label="Owner email" value={principalEmail} onChangeText={setPrincipalEmail} editable={!creating} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" maxLength={254} />
              <View style={styles.toolbar}>
                <ActionButton label="Cancel" disabled={creating} onPress={() => onClose(false)} />
                <ActionButton label={creating ? 'Creating...' : 'Create organization'} disabled={creating} onPress={() => submit()} />
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  title: { fontSize: 24, fontWeight: '800' },
  description: { fontSize: 14, lineHeight: 20 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  section: { gap: 8 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, gap: 8 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: 16 },
  modal: { maxHeight: '90%', borderRadius: 16 },
  modalContent: { padding: 18, gap: 12 },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  link: { fontSize: 13, lineHeight: 19 },
})
