import React, { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView, StyleSheet } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { ActionButton, Field, Note } from '../components/FormControls'
import type { RootStackParamList } from '../navigation/types'
import { useAuthStore } from '../stores/authStore'
import { useDMsStore } from '../stores/dmsStore'
import { useGroupsStore } from '../stores/groupsStore'

export function GroupMembersScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'GroupMembers'>) {
  const { groupId } = route.params
  const me = useAuthStore((state) => state.user?.id)
  const { users, usersError } = useDMsStore()
  const { details, groups, detailErrors, createGroup, changeMembers, detail } = useGroupsStore()
  const loadError = groupId ? detailErrors[groupId] : undefined
  const boundary = groupId ? groups.find((item) => item.id === groupId)?.sinceSequence : undefined
  const group = groupId ? details[groupId] : undefined
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const pending = useRef(false)
  useEffect(() => {
    active.current = true
    if (groupId && boundary !== undefined) detail(groupId)
    return () => { active.current = false }
  }, [groupId, detail, boundary])

  const candidates = users.filter((item) => item.id !== me && !group?.members.some((member) => member.id === item.id))
  const ids = selected.filter((id) => candidates.some((member) => member.id === id))
  async function submit(removeId?: string) {
    if (!active.current || pending.current || me !== useAuthStore.getState().user?.id) return
    if (groupId && !useGroupsStore.getState().details[groupId]?.members.some((item) => item.id === me)) {
      setError('You are no longer a member of this group.')
      return
    }
    pending.current = true; setBusy(true); setError('')
    try {
      const result = groupId ? await changeMembers(groupId, ids, removeId) : await createGroup(name, ids)
      if (!active.current) return
      if (!result.ok) { setError(result.message); return }
      if (!groupId && result.group) navigation.replace('Group', { groupId: result.group.id })
      else if (removeId && removeId === me) navigation.popToTop()
      else setSelected([])
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }
  function confirmRemoval(id: string, label: string) {
    const self = id === me
    Alert.alert(self ? 'Leave this group?' : 'Remove ' + label + '?',
      'Access to this group and its files will be lost. Any ongoing group call will end.', [
        { text: 'Cancel', style: 'cancel' },
        { text: self ? 'Leave' : 'Remove', style: 'destructive', onPress: () => submit(id) },
      ], { cancelable: true })
  }

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Note text={groupId ? 'New members only see messages and files shared after joining.' : 'Choose at least two other people to start a private group.'} />
    {!groupId && <Field label="Group name" value={name} onChangeText={setName} maxLength={100} editable={!busy} />}
    {groupId && !group && <Note text={boundary === undefined ? 'This group is no longer available to you.' : loadError || 'Loading group members...'} error={!!loadError} />}
    {groupId && boundary !== undefined && loadError && <ActionButton label="Reload group members" onPress={() => detail(groupId)} />}
    {group?.members.map((member) => member.id === me ? <Note key={member.id} text={member.name + ' (you)'} /> :
      <ActionButton key={member.id} label={'Remove ' + member.name} disabled={busy} onPress={() => confirmRemoval(member.id, member.name)} />)}
    {(!groupId || group) && <>
      <Field label="Search workspace members" value={search} onChangeText={setSearch} />
      {candidates.filter((member) => member.name.toLowerCase().includes(search.trim().toLowerCase())).map((member) =>
        <ActionButton key={member.id} disabled={busy} label={(ids.includes(member.id) ? 'Selected: ' : 'Select: ') + member.name}
          onPress={() => setSelected((items) => items.includes(member.id) ? items.filter((id) => id !== member.id) : [...items, member.id])} />)}
      <ActionButton label={busy ? 'Saving...' : groupId ? 'Add selected members' : 'Create group'}
        disabled={busy || (groupId ? ids.length < 1 : !name.trim() || ids.length < 2)} onPress={() => submit()} />
    </>}
    {group && me && <ActionButton danger label="Leave group" disabled={busy} onPress={() => confirmRemoval(me, 'yourself')} />}
    {(error || usersError || (group && loadError)) && <Note text={error || usersError || loadError || ''} error />}
    {usersError && <ActionButton label="Retry workspace members" onPress={useDMsStore.getState().fetchUsers} />}
  </ScrollView>
}

const styles = StyleSheet.create({ content: { padding: 16, paddingBottom: 40, gap: 10 } })
