import React, { useEffect, useMemo, useState } from 'react'
import { Alert, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import { ActionButton, Field, Note } from '../components/FormControls'
import { WEB_APP_URL } from '../config'
import type { PlatformMember } from '../stores/platformAdminStore'
import { isLastActiveOwner, memberStatus, renameOrganizationSchema, usePlatformAdminStore } from '../stores/platformAdminStore'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'

const EMPTY_MEMBERS: PlatformMember[] = []

export function PlatformOrganizationScreen({ token, organizationId, onBack }: {
  token: string
  organizationId: string
  onBack: () => void
}) {
  const palette = usePalette()
  const ownId = useAuthStore((state) => state.user?.id)
  const detail = usePlatformAdminStore((state) => state.detail)
  const detailLoading = usePlatformAdminStore((state) => state.detailLoading)
  const detailError = usePlatformAdminStore((state) => state.detailError)
  const needsLogin = usePlatformAdminStore((state) => state.needsLogin)
  const saving = usePlatformAdminStore((state) => state.saving)
  const loadOrganization = usePlatformAdminStore((state) => state.loadOrganization)
  const renameOrganization = usePlatformAdminStore((state) => state.renameOrganization)
  const updateMember = usePlatformAdminStore((state) => state.updateMember)
  const replaceSetupLink = usePlatformAdminStore((state) => state.replaceSetupLink)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [renameError, setRenameError] = useState('')
  const [actionError, setActionError] = useState('')
  const [editing, setEditing] = useState<PlatformMember | null>(null)
  const [setupLink, setSetupLink] = useState<{ email: string; token: string } | null>(null)
  const [shareError, setShareError] = useState('')
  const current = detail?.organization.id === organizationId ? detail : null
  const currentName = current?.organization.name
  const members = current?.members ?? EMPTY_MEMBERS
  const jobTitles = useMemo(() => {
    const values = new Map<string, string>()
    members.forEach((member) => {
      const title = member.tag?.trim()
      if (title && !values.has(title.toLowerCase())) values.set(title.toLowerCase(), title)
    })
    return [...values.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  }, [members])

  useEffect(() => { loadOrganization(token, organizationId) }, [loadOrganization, organizationId, token])
  useEffect(() => {
    if (currentName !== undefined) setName(currentName)
  }, [currentName])

  async function saveName() {
    setRenameError('')
    const parsed = renameOrganizationSchema.safeParse({ name })
    if (!parsed.success) {
      setRenameError(parsed.error.issues[0].message)
      return
    }
    if (parsed.data.name === current?.organization.name) {
      setRenaming(false)
      return
    }
    const result = await renameOrganization(token, organizationId, parsed.data.name)
    if (!result.ok) {
      setRenameError(result.message ?? 'Organization could not be renamed.')
      return
    }
    setRenaming(false)
  }

  function lockedReason(member: PlatformMember) {
    if (member.id === ownId) return 'You cannot change your own account here.'
    if (member.role === 'super_admin') return 'Platform administrators cannot be edited here.'
    return null
  }

  async function setActive(member: PlatformMember, isActive: boolean) {
    const message = isActive
      ? 'Reactivate ' + member.email + '? If they have not set a password, a new setup link will be created.'
      : 'Deactivate ' + member.email + '? They will lose access immediately. Their account record is kept.'
    Alert.alert(isActive ? 'Reactivate member?' : 'Deactivate member?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: isActive ? 'Reactivate' : 'Deactivate', style: isActive ? 'default' : 'destructive', onPress: async () => {
        setActionError('')
        const result = await updateMember(token, organizationId, member.id, { isActive })
        if (!result.ok) {
          setActionError(result.message ?? 'Member status could not be changed.')
          return
        }
        if (result.setupToken) setSetupLink({ email: member.email, token: result.setupToken })
      } },
    ])
  }

  function setAdminAccess(member: PlatformMember, giveAccess: boolean) {
    const message = giveAccess
      ? 'Give ' + member.email + ' organization admin access? They will be able to manage members and organization access.'
      : 'Remove admin access from ' + member.email + '? They will become a member.'
    Alert.alert(giveAccess ? 'Grant admin access?' : 'Revoke admin access?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: giveAccess ? 'Grant admin' : 'Revoke admin', style: giveAccess ? 'default' : 'destructive', onPress: async () => {
        setActionError('')
        const result = await updateMember(token, organizationId, member.id, { role: giveAccess ? 'owner' : 'member' })
        if (!result.ok) setActionError(result.message ?? 'Admin access could not be changed.')
      } },
    ])
  }

  async function createReplacementLink(member: PlatformMember) {
    Alert.alert('Replace setup link?', 'Create a new setup link for ' + member.email + '? Any earlier link stops working.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Create link', onPress: async () => {
        setActionError('')
        const result = await replaceSetupLink(token, organizationId, member.id)
        if (!result.ok) {
          setActionError(result.message ?? 'Setup link could not be created.')
          return
        }
        if (result.setupToken) setSetupLink({ email: member.email, token: result.setupToken })
      } },
    ])
  }

  async function shareLink() {
    if (!setupLink) return
    const url = WEB_APP_URL + '/set-password?token=' + encodeURIComponent(setupLink.token)
    const appUrl = 'multitenant://set-password?token=' + encodeURIComponent(setupLink.token)
    setShareError('')
    try {
      await Share.share({ message: 'Set your password in the browser:\n' + url + '\n\nOpen directly in the mobile app (if installed):\n' + appUrl })
    } catch {
      setShareError('The share sheet could not be opened. You can select and copy the setup link.')
    }
  }

  const inviteUrl = setupLink ? WEB_APP_URL + '/set-password?token=' + encodeURIComponent(setupLink.token) : ''
  const appInviteUrl = setupLink ? 'multitenant://set-password?token=' + encodeURIComponent(setupLink.token) : ''

  return (
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <ActionButton label="All organizations" onPress={onBack} />
        {needsLogin ? <Note text="Platform admin access is required. Sign in again." error /> : null}
        {current ? (
          <View style={styles.section}>
            {renaming ? (
              <>
                <Field label="Organization name" value={name} onChangeText={setName} editable={!saving} maxLength={80} />
                {renameError ? <Note text={renameError} error /> : null}
                <View style={styles.toolbar}>
                  <ActionButton label={saving ? 'Saving...' : 'Save name'} disabled={saving} onPress={() => saveName()} />
                  <ActionButton label="Cancel" disabled={saving} onPress={() => { setName(current.organization.name); setRenameError(''); setRenaming(false) }} />
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.title, { color: palette.foreground }]}>{current.organization.name}</Text>
                <Text style={{ color: palette.textSecondary }}>Created {new Date(current.organization.createdAt).toLocaleDateString()}</Text>
                <ActionButton label="Rename organization" disabled={saving} onPress={() => { setRenameError(''); setRenaming(true) }} />
              </>
            )}
          </View>
        ) : <Text style={[styles.title, { color: palette.foreground }]}>{detailLoading ? 'Loading organization...' : 'Organization'}</Text>}
        <View style={styles.toolbar}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Members</Text>
          <ActionButton label={detailLoading ? 'Refreshing...' : 'Refresh'} disabled={detailLoading || saving}
            onPress={() => loadOrganization(token, organizationId)} />
        </View>
        {detailError ? <View style={styles.section}><Note text={detailError} error /><ActionButton label="Retry" disabled={detailLoading} onPress={() => loadOrganization(token, organizationId)} /></View> : null}
        {actionError ? <Note text={actionError} error /> : null}
        {saving ? <Note text="Saving change..." /> : null}
        {detailLoading && !current ? <Note text="Loading members..." /> : null}
        {current && !members.length ? <Note text="This organization has no members." /> : null}
        {members.map((member) => (
          <MemberCard
            key={member.id}
            member={member}
            lockedReason={lockedReason(member)}
            lastOwner={isLastActiveOwner(member, members)}
            saving={saving}
            onEdit={() => { setActionError(''); setEditing(member) }}
            onToggleAdmin={(enabled) => setAdminAccess(member, enabled)}
            onToggleActive={(enabled) => setActive(member, enabled)}
            onReplacementLink={() => createReplacementLink(member)}
          />
        ))}
        <Note text="Platform administration covers accounts only. Messages, direct messages, files, tasks and meetings are not accessible here." />
        {setupLink ? (
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={[styles.cardTitle, { color: palette.foreground }]}>New setup link</Text>
            <Note text={'For ' + setupLink.email + '. Earlier links no longer work.'} />
            <Text accessibilityLabel="Member setup link" selectable style={[styles.link, { color: palette.accent }]}>{inviteUrl}</Text>
            <Text accessibilityLabel="Mobile app setup link" selectable style={[styles.link, { color: palette.accent }]}>{appInviteUrl}</Text>
            <ActionButton label="Share setup link" onPress={() => shareLink()} />
            {shareError ? <Note text={shareError} error /> : null}
            <ActionButton label="Done" onPress={() => { setSetupLink(null); setShareError('') }} />
          </View>
        ) : null}
      </ScrollView>
      {editing ? <EditMemberModal key={editing.id} member={editing} saving={saving} jobTitles={jobTitles}
        onClose={() => setEditing(null)} onSave={async (changes) => {
          const result = await updateMember(token, organizationId, editing.id, changes)
          if (result.ok) {
            setEditing(null)
            if (result.setupToken) setSetupLink({ email: editing.email, token: result.setupToken })
          }
          return result
        }} /> : null}
    </View>
  )
}

function MemberCard({ member, lockedReason, lastOwner, saving, onEdit, onToggleAdmin, onToggleActive, onReplacementLink }: {
  member: PlatformMember
  lockedReason: string | null
  lastOwner: boolean
  saving: boolean
  onEdit: () => void
  onToggleAdmin: (enabled: boolean) => void
  onToggleActive: (enabled: boolean) => void
  onReplacementLink: () => void
}) {
  const palette = usePalette()
  const status = memberStatus(member)
  const admin = member.role === 'owner' || member.role === 'admin'
  const isPending = status === 'Pending'
  const isDeactivated = status === 'Deactivated'
  const adminLocked = lockedReason ?? (admin && lastOwner ? 'An organization must keep at least one active admin.' : null)
  const statusLocked = lockedReason ?? (status !== 'Deactivated' && lastOwner ? 'An organization must keep at least one active admin.' : null)

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <Text style={[styles.cardTitle, { color: palette.foreground }]}>{member.name}</Text>
      <Text style={{ color: palette.textSecondary }}>{member.email}</Text>
      <Text style={{ color: palette.foreground }}>
        {(member.role === 'owner' || member.role === 'admin') ? 'Admin' : member.role === 'super_admin' ? 'Platform admin' : 'Member'}
        {' · '}{status}
      </Text>
      {member.tag ? <Text style={{ color: palette.textSecondary }}>{member.tag}</Text> : null}
      {status === 'Active' && !lockedReason ? (
        <ActionButton label={admin ? 'Revoke admin access' : 'Grant admin access'} disabled={saving || !!adminLocked}
          onPress={() => onToggleAdmin(!admin)} />
      ) : null}
      {adminLocked && admin ? <Note text={adminLocked} /> : null}
      <View style={styles.toolbar}>
        <ActionButton label="Edit details" disabled={saving || !!lockedReason} onPress={onEdit} />
        {isDeactivated
          ? <ActionButton label="Reactivate" disabled={saving || !!lockedReason} onPress={() => onToggleActive(true)} />
          : <ActionButton label="Deactivate" danger disabled={saving || !!statusLocked} onPress={() => onToggleActive(false)} />}
        {isPending ? <ActionButton label="Replacement setup link" disabled={saving || !!lockedReason} onPress={onReplacementLink} /> : null}
      </View>
      {statusLocked && !isDeactivated ? <Note text={statusLocked} /> : null}
    </View>
  )
}

function EditMemberModal({ member, saving, jobTitles, onClose, onSave }: {
  member: PlatformMember
  saving: boolean
  jobTitles: string[]
  onClose: () => void
  onSave: (changes: { name?: string; email?: string; tag?: string }) => Promise<{ ok: boolean; message?: string }>
}) {
  const palette = usePalette()
  const [name, setName] = useState(member.name)
  const [email, setEmail] = useState(member.email)
  const [tag, setTag] = useState(member.tag ?? '')
  const [error, setError] = useState('')

  async function save() {
    setError('')
    const changes: { name?: string; email?: string; tag?: string } = {}
    if (name.trim() !== member.name) changes.name = name
    if (email.trim().toLowerCase() !== member.email) changes.email = email
    if (tag.trim() !== (member.tag ?? '')) changes.tag = tag
    if (!Object.keys(changes).length) {
      setError('No changes to save.')
      return
    }
    const result = await onSave(changes)
    if (!result.ok) setError(result.message ?? 'Member details could not be saved.')
  }

  return (
    <View style={[styles.modalBackdrop, { backgroundColor: palette.overlay }]}>
      <ScrollView keyboardShouldPersistTaps="handled" style={[styles.modal, { backgroundColor: palette.surface }]} contentContainerStyle={styles.modalContent}>
        <Text style={[styles.cardTitle, { color: palette.foreground }]}>Edit member details</Text>
        <Note text={member.email} />
        {error ? <Note text={error} error /> : null}
        <Field label="Full name" value={name} onChangeText={setName} editable={!saving} autoComplete="name" />
        <Field label="Email" value={email} onChangeText={setEmail} editable={!saving} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" maxLength={254} />
        <Field label="Job title (optional)" value={tag} onChangeText={setTag} editable={!saving} maxLength={60}
          placeholder={jobTitles.length ? jobTitles.slice(0, 3).join(', ') : 'e.g. Teacher or Engineer'} />
        <View style={styles.toolbar}>
          <ActionButton label="Cancel" disabled={saving} onPress={onClose} />
          <ActionButton label={saving ? 'Saving...' : 'Save changes'} disabled={saving} onPress={() => save()} />
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  title: { fontSize: 24, fontWeight: '800' },
  sectionTitle: { flex: 1, fontSize: 19, fontWeight: '700' },
  section: { gap: 10 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  modalBackdrop: { ...StyleSheet.absoluteFill, zIndex: 2, justifyContent: 'center', padding: 16 },
  modal: { maxHeight: '90%', borderRadius: 16 },
  modalContent: { padding: 18, gap: 12 },
  link: { fontSize: 13, lineHeight: 19 },
})
