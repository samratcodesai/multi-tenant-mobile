import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { Result } from '../lib/http'
import type { Attachment } from '../lib/schemas'
import { useAttachmentDraft } from '../hooks/useAttachmentDraft'
import { usePalette } from '../theme'
import type { DMUser } from '../stores/dmsStore'

const MAX_LENGTH = 2000
const TYPING_IDLE_MS = 2000

export interface ReplyDraft {
  id: string
  senderName: string
  content: string
  deletedAt?: string | null
}

export function Composer({
  placeholder,
  onSend,
  onTyping,
  attachmentKind,
  conversationId,
  mentionUsers = [],
  replyTo,
  onClearReply,
}: {
  placeholder: string
  onSend: (content: string, attachments: Attachment[], mentionedUserIds: string[], replyToId?: string) => Promise<Result>
  onTyping?: (active: boolean) => void
  attachmentKind: 'channel' | 'dm' | 'group'
  conversationId: string
  mentionUsers?: DMUser[]
  replyTo?: ReplyDraft | null
  onClearReply?: () => void
}) {
  const palette = usePalette()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mentionPicker, setMentionPicker] = useState(false)
  const [mentionedUsers, setMentionedUsers] = useState<DMUser[]>([])
  const attachments = useAttachmentDraft(attachmentKind, conversationId)
  const typing = useRef(false)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function stopTyping() {
    clearTimeout(idle.current)
    if (typing.current) {
      typing.current = false
      onTyping?.(false)
    }
  }

  useEffect(() => stopTyping, []) // eslint-disable-line react-hooks/exhaustive-deps

  function change(value: string) {
    setText(value)
    setError(null)
    setMentionedUsers((members) => members.filter((member) => value.includes('@' + member.name)))
    if (!onTyping) return
    if (!value.trim()) {
      stopTyping()
      return
    }
    if (!typing.current) {
      typing.current = true
      onTyping(true)
    }
    clearTimeout(idle.current)
    idle.current = setTimeout(stopTyping, TYPING_IDLE_MS)
  }

  async function send() {
    const content = text.trim()
    if ((!content && !attachments.attachments.length) || attachments.blocked || sending) return
    stopTyping()
    setSending(true)
    try {
      const mentions = mentionedUsers.filter((member) => content.includes('@' + member.name))
      const result = await onSend(
        content,
        attachments.attachments,
        mentions.map((member) => member.id),
        replyTo?.id,
      )
      if (!result.ok) {
        setError(result.message ?? 'Message could not be sent.')
        return
      }
      setText('')
      setMentionedUsers((current) => current.filter((member) => !mentions.some((sent) => sent.id === member.id)))
      attachments.clear()
      onClearReply?.()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  function addMention(member: DMUser) {
    if (mentionedUsers.length >= 20 || mentionedUsers.some((selected) => selected.id === member.id)) {
      setMentionPicker(false)
      return
    }
    setMentionedUsers((current) => [...current, member])
    setText((current) => (current && !current.endsWith(' ') ? current + ' ' : current) + '@' + member.name + ' ')
    setMentionPicker(false)
  }

  const disabled = (!text.trim() && !attachments.attachments.length) || attachments.blocked || sending
  return (
    <View style={[styles.wrap, { backgroundColor: palette.surface, borderTopColor: palette.border }]}>
      {(error || attachments.error) && <Text style={[styles.error, { color: palette.danger }]}>{error ?? attachments.error}</Text>}
      {replyTo && (
        <View style={[styles.reply, { borderLeftColor: palette.accent, backgroundColor: palette.surfaceRaised }]}>
          <View style={styles.replyText}>
            <Text numberOfLines={1} style={{ color: palette.accent, fontWeight: '700' }}>
              Replying to {replyTo.senderName}
            </Text>
            <Text numberOfLines={2} style={{ color: palette.textSecondary }}>
              {replyTo.deletedAt ? 'Message deleted' : replyTo.content}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={onClearReply} hitSlop={8}>
            <Text style={{ color: palette.textSecondary, fontSize: 20 }}>×</Text>
          </Pressable>
        </View>
      )}
      {mentionedUsers.length > 0 && (
        <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          {mentionedUsers.map((member) => (
            <Pressable
              key={member.id}
              accessibilityRole="button"
              accessibilityLabel={'Remove mention of ' + member.name}
              onPress={() => setMentionedUsers((current) => current.filter((entry) => entry.id !== member.id))}
              style={[styles.mentionChip, { backgroundColor: palette.accentSubtle }]}
            >
              <Text style={{ color: palette.accent }}>@{member.name} ×</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {attachments.files.length > 0 && (
        <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          {attachments.files.map((file) => (
            <View key={file.key} style={[styles.fileChip, { backgroundColor: palette.surfaceRaised, borderColor: palette.border }]}>
              <Text numberOfLines={1} style={[styles.fileName, { color: palette.foreground }]}>
                {file.busy ? 'Uploading · ' : file.error ? 'Failed · ' : ''}{file.name}
              </Text>
              {file.busy ? <ActivityIndicator size="small" color={palette.accent} /> : (
                <View style={styles.fileActions}>
                  {file.error && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={(file.saved ? 'Retry removal of ' : 'Retry upload of ') + file.name}
                      onPress={() => void attachments.retry(file.key)}
                    >
                      <Text style={{ color: palette.danger, fontSize: 12, fontWeight: '700' }}>{file.saved ? 'Retry removal' : 'Retry'}</Text>
                    </Pressable>
                  )}
                  <Pressable accessibilityRole="button" accessibilityLabel={'Remove ' + file.name} onPress={() => void attachments.remove(file.key)}>
                    <Text style={{ color: palette.textSecondary, fontSize: 18 }}>×</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}
      {attachments.files.filter((file) => file.error).map((file) => (
        <Text key={file.key + ':error'} style={[styles.error, { color: palette.danger }]}>
          {file.name + ': ' + file.error}
        </Text>
      ))}
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Attach file"
          onPress={() => void attachments.select()}
          disabled={sending || attachments.files.length >= 5}
          style={[styles.tool, { borderColor: palette.border, opacity: sending || attachments.files.length >= 5 ? 0.5 : 1 }]}
        >
          <Text style={{ color: palette.accent, fontWeight: '700' }}>＋</Text>
        </Pressable>
        {mentionUsers.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mention a teammate"
            onPress={() => setMentionPicker(true)}
            disabled={sending || mentionedUsers.length >= 20}
            style={[styles.tool, { borderColor: palette.border, opacity: sending || mentionedUsers.length >= 20 ? 0.5 : 1 }]}
          >
            <Text style={{ color: palette.accent, fontWeight: '700' }}>@</Text>
          </Pressable>
        )}
        <TextInput
          value={text}
          onChangeText={change}
          placeholder={placeholder}
          placeholderTextColor={palette.textSecondary}
          multiline
          maxLength={MAX_LENGTH}
          accessibilityLabel={placeholder}
          style={[styles.input, { color: palette.foreground, backgroundColor: palette.background, borderColor: palette.border }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={send}
          style={[styles.send, { backgroundColor: disabled ? palette.surfaceRaised : palette.accent }]}
        >
          {sending ? (
            <ActivityIndicator color={palette.accentForeground} />
          ) : (
            <Text style={{ color: disabled ? palette.textSecondary : palette.accentForeground, fontWeight: '700' }}>Send</Text>
          )}
        </Pressable>
      </View>
      <Modal visible={mentionPicker} transparent animationType="slide" onRequestClose={() => setMentionPicker(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.mentionModal, { backgroundColor: palette.surface }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Mention a teammate</Text>
            <ScrollView>
              {mentionUsers.map((member) => (
                <Pressable key={member.id} onPress={() => addMention(member)} style={[styles.memberRow, { borderBottomColor: palette.border }]}>
                  <Text style={{ color: palette.foreground }}>{member.name}</Text>
                  {mentionedUsers.some((selected) => selected.id === member.id) && <Text style={{ color: palette.accent }}>Mentioned</Text>}
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setMentionPicker(false)} style={styles.cancel}>
              <Text style={{ color: palette.accent, fontWeight: '700' }}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  tool: { width: 38, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 16,
  },
  send: { height: 42, minWidth: 64, borderRadius: 21, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  error: { fontSize: 13, marginBottom: 6 },
  chips: { gap: 6, paddingBottom: 6 },
  mentionChip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  fileChip: { maxWidth: 220, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 5 },
  fileActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fileName: { flexShrink: 1, fontSize: 12 },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 8, borderLeftWidth: 3, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 8 },
  replyText: { flex: 1, gap: 2 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  mentionModal: { maxHeight: '70%', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 24 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  memberRow: { minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cancel: { alignItems: 'center', paddingTop: 14 },
})
