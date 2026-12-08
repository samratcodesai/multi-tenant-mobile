import React, { useMemo, useState } from 'react'
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, SectionList, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Avatar, Badge } from '../components/Avatar'
import type { RootStackParamList } from '../navigation/types'
import type { PublicStatus } from '../lib/presence'
import { useAuthStore } from '../stores/authStore'
import { useChannelsStore } from '../stores/channelsStore'
import { useDMsStore } from '../stores/dmsStore'
import { useGroupsStore } from '../stores/groupsStore'
import { useOrgStore } from '../stores/orgStore'
import { useUnreadStore } from '../stores/unreadStore'
import { usePalette } from '../theme'

type Item =
  | { kind: 'channel'; id: string; title: string; subtitle?: string; unread: number }
  | { kind: 'dm'; id: string; title: string; subtitle?: string; unread: number; imageUrl?: string | null; status?: PublicStatus }
  | { kind: 'group'; id: string; title: string; subtitle?: string; unread: number }

export function ChatsScreen() {
  const palette = usePalette()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const me = useAuthStore((state) => state.user)
  const org = useOrgStore((state) => state.org)
  const { channels, loading: channelsLoading, error: channelsError } = useChannelsStore()
  const { users, statuses, presenceReady, usersError } = useDMsStore()
  const groups = useGroupsStore((state) => state.groups)
  const groupsError = useGroupsStore((state) => state.error)
  const unread = useUnreadStore()
  const [filter, setFilter] = useState('')
  const [creating, setCreating] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const sections = useMemo(() => {
    const term = filter.trim().toLowerCase()
    const match = (item: Item) => !term || item.title.toLowerCase().includes(term)
    const channelItems: Item[] = [...channels]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((channel) => ({
        kind: 'channel',
        id: channel.id,
        title: '# ' + channel.name,
        subtitle: channel.description || undefined,
        unread: unread.channels[channel.id] ?? 0,
      }))
    // Own account first as the notes-to-self space, then everyone else alphabetically.
    const people = [...users].sort((a, b) => (a.id === me?.id ? -1 : b.id === me?.id ? 1 : a.name.localeCompare(b.name)))
    const dmItems: Item[] = people.map((user) => {
      const presence = statuses[user.id]
      return {
        kind: 'dm',
        id: user.id,
        title: user.id === me?.id ? user.name + ' (you)' : user.name,
        subtitle: user.id === me?.id ? 'Notes to self' : presence?.message ?? user.statusMessage ?? user.tag ?? undefined,
        unread: unread.dms[user.id] ?? 0,
        imageUrl: user.avatarUrl,
        status: presenceReady ? presence?.status ?? 'offline' : undefined,
      }
    })
    const groupItems: Item[] = groups.map((group) => ({ kind: 'group', id: group.id, title: group.name, unread: group.unreadCount }))
    return [
      { title: 'Channels', key: 'channels', data: channelItems.filter(match), action: true },
      { title: 'Direct messages', key: 'dms', data: dmItems.filter(match), action: false },
      { title: 'Groups', key: 'groups', data: groupItems.filter(match), action: true },
    ].filter((section) => section.data.length || !term)
  }, [channels, users, statuses, presenceReady, groups, unread.channels, unread.dms, me?.id, filter])

  async function refresh() {
    setRefreshing(true)
    await Promise.all([
      useOrgStore.getState().fetchOrg(),
      useChannelsStore.getState().fetchChannels(),
      useDMsStore.getState().fetchUsers(),
      useGroupsStore.getState().load(),
      useUnreadStore.getState().refresh(),
    ])
    setRefreshing(false)
  }

  function open(item: Item) {
    if (item.kind === 'channel') navigation.navigate('Channel', { channelId: item.id })
    else if (item.kind === 'dm') navigation.navigate('DirectMessage', { userId: item.id })
    else navigation.navigate('Group', { groupId: item.id })
  }

  const errors = [channelsError, usersError, groupsError, unread.error].filter(Boolean)
  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { backgroundColor: palette.navigation }]}>
        <Avatar name={org?.name ?? 'Workspace'} imageUrl={org?.logoUrl} size={36} />
        <View style={styles.flex}>
          <Text numberOfLines={1} style={[styles.workspace, { color: palette.navigationForeground }]}>
            {org?.name ?? 'Workspace'}
          </Text>
          <Text numberOfLines={1} style={{ color: palette.navigationForeground, opacity: 0.75, fontSize: 13 }}>
            {me?.name}
          </Text>
        </View>
      </View>
      <TextInput
        value={filter}
        onChangeText={setFilter}
        placeholder="Search channels and people"
        accessibilityLabel="Search channels and people"
        placeholderTextColor={palette.textSecondary}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        style={[styles.search, { color: palette.foreground, backgroundColor: palette.surface, borderColor: palette.border }]}
      />
      <Pressable accessibilityRole="button" accessibilityLabel="Search message history"
        onPress={() => navigation.navigate('MessageSearch')}
        style={[styles.messageSearch, { backgroundColor: palette.accentSubtle }]}>
        <Text style={[styles.searchActionText, { color: palette.accent }]}>Search message history</Text>
      </Pressable>
      {errors.length > 0 && (
        <Text style={[styles.banner, { color: palette.danger, backgroundColor: palette.dangerSubtle }]}>{errors.join(' ')}</Text>
      )}
      {channelsLoading && !channels.length ? (
        <ActivityIndicator style={styles.loading} color={palette.accent} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.kind + ':' + item.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={palette.accent} />}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>{section.title.toUpperCase()}</Text>
              {section.action && (
                <Pressable accessibilityRole="button" accessibilityLabel={section.key === 'groups' ? 'Create group' : 'Create channel'} hitSlop={12}
                  onPress={() => section.key === 'groups' ? navigation.navigate('GroupMembers', {}) : setCreating(true)}>
                  <Text style={{ color: palette.accent, fontSize: 22, fontWeight: '600' }}>+</Text>
                </Pressable>
              )}
            </View>
          )}
          renderSectionFooter={({ section }) =>
            !section.data.length ? (
              <Text style={[styles.none, { color: palette.textSecondary }]}>
                {section.key === 'groups' ? 'No groups yet.' : 'Nothing here yet.'}
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.title + (item.unread ? ', ' + item.unread + ' unread' : '')}
              onPress={() => open(item)}
              style={({ pressed }) => [styles.item, { backgroundColor: pressed ? palette.surfaceRaised : 'transparent' }]}
            >
              {item.kind === 'dm' ? (
                <Avatar name={item.title} imageUrl={item.imageUrl} status={item.status} size={40} />
              ) : (
                <View style={[styles.icon, { backgroundColor: palette.accentSubtle }]}>
                  <Text style={{ color: palette.accent, fontWeight: '800', fontSize: 18 }}>
                    {item.kind === 'channel' ? '#' : '\u{1F465}'}
                  </Text>
                </View>
              )}
              <View style={styles.flex}>
                <Text numberOfLines={1} style={[styles.itemTitle, { color: palette.foreground, fontWeight: item.unread ? '800' : '600' }]}>
                  {item.kind === 'channel' ? item.title.slice(2) : item.title}
                </Text>
                {item.subtitle && (
                  <Text numberOfLines={1} style={{ color: palette.textSecondary, fontSize: 13 }}>
                    {item.subtitle}
                  </Text>
                )}
              </View>
              <Badge count={item.unread} />
            </Pressable>
          )}
        />
      )}
      <CreateChannelModal
        visible={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false)
          navigation.navigate('Channel', { channelId: id })
        }}
      />
    </SafeAreaView>
  )
}

function CreateChannelModal({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const palette = usePalette()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  async function create() {
    const value = name.trim()
    if (!value || busy) return
    setBusy(true)
    const result = await useChannelsStore.getState().createChannel(value)
    setBusy(false)
    if (!result.ok || !result.channel) {
      Alert.alert('Channel not created', result.message ?? 'Please retry.')
      return
    }
    setName('')
    onCreated(result.channel.id)
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: palette.overlay }]}>
        <View style={[styles.dialog, { backgroundColor: palette.surface }]}>
          <Text style={[styles.dialogTitle, { color: palette.foreground }]}>New channel</Text>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            placeholder="e.g. marketing"
            maxLength={80}
            placeholderTextColor={palette.textSecondary}
            accessibilityLabel="Channel name"
            onSubmitEditing={create}
            style={[
              styles.search,
              styles.dialogInput,
              { color: palette.foreground, backgroundColor: palette.background, borderColor: palette.border },
            ]}
          />
          <View style={styles.dialogActions}>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.dialogButton}>
              <Text style={{ color: palette.textSecondary, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!name.trim() || busy}
              onPress={create}
              style={[styles.dialogButton, { backgroundColor: palette.accent, opacity: !name.trim() || busy ? 0.5 : 1 }]}
            >
              <Text style={{ color: palette.accentForeground, fontWeight: '700' }}>{busy ? 'Creating...' : 'Create'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  workspace: { fontSize: 18, fontWeight: '800' },
  search: {
    marginHorizontal: 12,
    marginTop: 12,
    marginBottom: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 15,
  },
  messageSearch: { marginHorizontal: 12, marginTop: 8, minHeight: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  searchActionText: { fontWeight: '700' },
  banner: { marginHorizontal: 12, marginTop: 8, padding: 10, borderRadius: 8, fontSize: 13 },
  loading: { marginTop: 40 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 6,
  },
  sectionTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8 },
  none: { paddingHorizontal: 16, fontSize: 14 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
  icon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { fontSize: 16 },
  overlay: { flex: 1, justifyContent: 'center', padding: 24 },
  dialog: { borderRadius: 14, padding: 20 },
  dialogTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  dialogInput: { marginHorizontal: 0 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  dialogButton: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
})
