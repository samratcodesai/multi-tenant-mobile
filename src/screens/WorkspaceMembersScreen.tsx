import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import { Avatar } from '../components/Avatar'
import { ActionButton, Field, Note } from '../components/FormControls'
import { WEB_APP_URL } from '../config'
import type { MemberChanges, MemberInvite, WorkspaceMember } from '../stores/workspaceMembersStore'
import {
  lastActiveOwner,
  memberEditReason,
  memberRemovalReason,
  memberStatus,
  roleLabel,
  useWorkspaceMembersStore,
} from '../stores/workspaceMembersStore'
import { useAuthStore } from '../stores/authStore'
import { usePalette } from '../theme'

type ActorRole = 'owner' | 'admin'
type FormResult = { ok: boolean; message?: string; setupToken?: string }

function Choice({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  const palette = usePalette()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.choice, { backgroundColor: selected ? palette.accentSubtle : palette.surface, borderColor: selected ? palette.accent : palette.border, opacity: disabled ? 0.6 : 1 }]}
    >
      <Text style={{ color: selected ? palette.accent : palette.foreground, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}

function MemberFormModal({ member, actorRole, jobTitles, roleLocked, onClose, onComplete }: {
  member?: WorkspaceMember
  actorRole: ActorRole
  jobTitles: string[]
  roleLocked: boolean
  onClose: () => void
  onComplete: (setupToken?: string) => void
}) {
  const palette = usePalette()
  const saving = useWorkspaceMembersStore((state) => state.saving)
  const invite = useWorkspaceMembersStore((state) => state.invite)
  const edit = useWorkspaceMembersStore((state) => state.edit)
  const [name, setName] = useState(member?.name ?? '')
  const [email, setEmail] = useState(member?.email ?? '')
  const [tag, setTag] = useState(member?.tag ?? '')
  const [role, setRole] = useState<'owner' | 'admin' | 'member'>(
    member?.role === 'owner' ? 'owner' : member?.role === 'admin' ? 'admin' : 'member',
  )
  const [error, setError] = useState('')

  const choices: Array<{ value: 'owner' | 'admin' | 'member'; label: string }> = [
    { value: 'member', label: 'Member' },
    ...(actorRole === 'owner' ? [{ value: 'owner' as const, label: 'Admin' }] : []),
    ...(member?.role === 'admin' ? [{ value: 'admin' as const, label: 'Admin (legacy)' }] : []),
  ]

  async function save() {
    setError('')
    let result: FormResult
    if (member) {
      const changes: MemberChanges = {}
      if (name.trim() !== member.name) changes.name = name
      if (email.trim().toLowerCase() !== member.email) changes.email = email
      if (role !== member.role) changes.role = role
      if (tag.trim() !== (member.tag ?? '')) changes.tag = tag
      if (!Object.keys(changes).length) {
        setError('No changes to save.')
        return
      }
      result = await edit(member.id, changes)
    } else {
      const invitation: MemberInvite = { name, email, role, tag }
      result = await invite(invitation)
    }
    if (!result.ok) {
      setError(result.message ?? 'The member change could not be confirmed.')
      return
    }
    onComplete(result.setupToken)
  }

  function submit() {
    if ((member ? role !== member.role : role === 'owner') && role === 'owner') {
      Alert.alert('Grant admin access?', 'This person will be able to manage members and organization access.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Grant admin', onPress: () => { void save() } },
      ])
      return
    }
    void save()
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => { if (!saving) onClose() }}>
      <View style={[styles.modalBackdrop, { backgroundColor: palette.overlay }]}>
        <ScrollView keyboardShouldPersistTaps="handled" style={[styles.modal, { backgroundColor: palette.surface }]} contentContainerStyle={styles.modalContent}>
          <Text style={[styles.modalTitle, { color: palette.foreground }]}>{member ? 'Edit member' : 'Invite member'}</Text>
          {member && <Note text={member.email} />}
          {error ? <Note text={error} error /> : null}
          <Field label="Full name" value={name} onChangeText={setName} editable={!saving} autoComplete="name" />
          <Field label="Email" value={email} onChangeText={setEmail} editable={!saving} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" maxLength={254} />
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: palette.foreground }]}>Access level</Text>
            <View style={styles.choiceRow}>
              {choices.map((choice) => (
                <Choice key={choice.value} label={choice.label} selected={role === choice.value}
                  disabled={saving || roleLocked} onPress={() => setRole(choice.value)} />
              ))}
            </View>
            {roleLocked && <Note text="An organization must keep at least one active admin." />}
          </View>
          <Field label="Job title (optional)" value={tag} onChangeText={setTag} editable={!saving} maxLength={60}
            placeholder={jobTitles.length ? jobTitles.slice(0, 3).join(', ') : 'e.g. Teacher or Engineer'} />
          <View style={styles.buttonRow}>
            <ActionButton label="Cancel" disabled={saving} onPress={onClose} />
            <ActionButton label={saving ? (member ? 'Saving...' : 'Inviting...') : (member ? 'Save changes' : 'Invite member')}
              disabled={saving || roleLocked && role !== member?.role} onPress={submit} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  )
}

export function WorkspaceMembersScreen() {
  const palette = usePalette()
  const user = useAuthStore((state) => state.user)
  const members = useWorkspaceMembersStore((state) => state.members)
  const loading = useWorkspaceMembersStore((state) => state.loading)
  const saving = useWorkspaceMembersStore((state) => state.saving)
  const error = useWorkspaceMembersStore((state) => state.error)
  const load = useWorkspaceMembersStore((state) => state.load)
  const remove = useWorkspaceMembersStore((state) => state.remove)
  const [editing, setEditing] = useState<WorkspaceMember | null>(null)
  const [adding, setAdding] = useState(false)
  const [setupToken, setSetupToken] = useState('')
  const [setupLinkLabel, setSetupLinkLabel] = useState('Member setup link')
  const [shareError, setShareError] = useState('')
  const actorRole = user?.role === 'owner' || user?.role === 'admin' ? user.role : null
  const ownId = user?.id ?? ''
  const jobTitles = useMemo(() => {
    const values = new Map<string, string>()
    members.forEach((member) => {
      const title = member.tag?.trim()
      if (title && !values.has(title.toLowerCase())) values.set(title.toLowerCase(), title)
    })
    return [...values.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  }, [members])

  useEffect(() => { void load() }, [load])

  if (!actorRole) return <View style={[styles.content, { backgroundColor: palette.background }]}><Note text="Owner or admin access is required to manage workspace members." error /></View>

  function completeMemberChange(token?: string) {
    setAdding(false)
    setEditing(null)
    if (token) {
      setSetupToken(token)
      setSetupLinkLabel(editing ? 'Replacement setup link' : 'Member setup link')
    }
    void load()
  }

  function confirmRemoval(member: WorkspaceMember) {
    Alert.alert('Remove member?', member.email + ' will lose access immediately. Their record and message history will be kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        const result = await remove(member.id)
        if (!result.ok) Alert.alert('Member could not be removed', result.message ?? 'Refresh the member list and retry.')
      } },
    ], { cancelable: true })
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
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.description, { color: palette.textSecondary }]}>Manage invitations and access to your organization.</Text>
        <View style={styles.toolbar}>
          <ActionButton label={loading ? 'Refreshing...' : 'Refresh'} disabled={loading || saving} onPress={() => void load()} />
          <ActionButton label="Add member" disabled={saving} onPress={() => { setSetupToken(''); setAdding(true) }} />
        </View>
        {error && <View style={styles.section}><Note text={error} error /><ActionButton label="Retry" disabled={loading || saving} onPress={() => void load()} /></View>}
        {loading && members.length === 0 && <Note text="Loading members..." />}
        {saving && <Note text="Updating members..." />}
        {!loading && !error && members.length === 0 && <Note text="No members found." />}
        {members.map((member) => {
          const editReason = memberEditReason(member, actorRole)
          const removeReason = memberRemovalReason(member, ownId)
          return (
            <View key={member.id} style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <View style={styles.memberHeader}>
                <Avatar name={member.name} imageUrl={member.avatarUrl} size={44} />
                <View style={styles.memberText}>
                  <Text style={[styles.memberName, { color: palette.foreground }]}>{member.name}{member.id === ownId ? ' (you)' : ''}</Text>
                  <Text style={{ color: palette.textSecondary }}>{member.email}</Text>
                </View>
              </View>
              <Text style={{ color: palette.foreground }}>{roleLabel(member.role)} · {memberStatus(member)}</Text>
              {member.tag ? <Text style={{ color: palette.textSecondary }}>{member.tag}</Text> : null}
              {editReason || removeReason ? <Note text={editReason ?? removeReason ?? ''} /> : null}
              <View style={styles.buttonRow}>
                <ActionButton label="Edit" disabled={saving || !!editReason} onPress={() => { setSetupToken(''); setEditing(member) }} />
                <ActionButton label="Remove" danger disabled={saving || !!removeReason} onPress={() => confirmRemoval(member)} />
              </View>
            </View>
          )
        })}
        <Note text="Removal disables access and keeps the member record and message history. You cannot remove yourself, admins, or platform administrators." />
        {setupToken ? (
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={[styles.memberName, { color: palette.foreground }]}>Share this setup link</Text>
            <Note text="The link expires in 24 hours, can be used once, and no email is sent automatically." />
            <Note text="Use the web link in a browser, or the app link when MultiTenantMobile is installed." />
            <Text accessibilityLabel={setupLinkLabel} selectable style={[styles.link, { color: palette.accent }]}>{inviteUrl}</Text>
            <Text accessibilityLabel="Mobile app setup link" selectable style={[styles.link, { color: palette.accent }]}>{appInviteUrl}</Text>
            <ActionButton label="Share setup link" onPress={shareLink} />
            <ActionButton label="Done" onPress={() => { setSetupToken(''); setShareError('') }} />
            {shareError ? <Note text={shareError} error /> : null}
          </View>
        ) : null}
      </ScrollView>
      {adding ? <MemberFormModal actorRole={actorRole} jobTitles={jobTitles} roleLocked={false} onClose={() => setAdding(false)} onComplete={completeMemberChange} /> : null}
      {editing ? <MemberFormModal member={editing} actorRole={actorRole} jobTitles={jobTitles}
        roleLocked={lastActiveOwner(editing, members)} onClose={() => setEditing(null)} onComplete={completeMemberChange} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  description: { fontSize: 14 },
  toolbar: { flexDirection: 'row', gap: 10 },
  section: { gap: 8 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, gap: 10 },
  memberHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  memberText: { flex: 1, gap: 2 },
  memberName: { fontSize: 16, fontWeight: '700' },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: 16 },
  modal: { maxHeight: '90%', borderRadius: 16 },
  modalContent: { padding: 18, gap: 12 },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  fieldGroup: { gap: 8 },
  fieldLabel: { fontSize: 15, fontWeight: '600' },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 8, paddingHorizontal: 12 },
  link: { fontSize: 13, lineHeight: 19 },
})
