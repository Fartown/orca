import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { ChevronDown, ChevronRight, Pencil, Send, Trash2, X } from 'lucide-react-native'
import type {
  LocalTask,
  LocalTaskEvent,
  LocalTaskStatusDef
} from '../../../src/shared/local-tasks/local-task-types'
import { isLocalTaskProgressPayload } from '../../../src/shared/local-tasks/local-task-progress'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { ConfirmModal } from '../components/sheets/ConfirmModal'
import { MobileMarkdown } from '../components/markdown/MobileMarkdown'
import { radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { LocalTasksApi } from './local-tasks-api'
import { formatLocalTaskAgo, localTasksCopy } from './local-tasks-copy'
import { localTasksPageCopy } from './local-tasks-page-copy'
import { describeLocalTaskEvent } from './local-task-event-copy'
import { localTaskWriteMessage } from './local-task-failure-message'
import { createLocalTaskOperationIds, sendLocalTaskWrite } from './local-task-operation-ids'
import { localTaskStylesSheet } from './local-tasks-styles'
import type { useLocalTaskEvents } from './use-local-tasks-library'

type Props = {
  api: LocalTasksApi
  taskId: string
  /** Read once by the page, which also numbers the writebacks from them. */
  events: ReturnType<typeof useLocalTaskEvents>
  statuses: Map<string, LocalTaskStatusDef>
  tasksById: ReadonlyMap<string, LocalTask>
  now: number
  readOnly: boolean
  canRead: boolean
  onChanged: () => void
}

export function LocalTaskActivitySection(props: Props) {
  const t = useMobileTranslation()
  const localTaskStyles = useThemedStyles(localTaskStylesSheet)
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const copy = localTasksCopy(t)
  const page = localTasksPageCopy(t)
  const { events, error: eventsError, retry } = props.events
  const [ids] = useState(() => ({
    add: createLocalTaskOperationIds(),
    edit: createLocalTaskOperationIds(),
    remove: createLocalTaskOperationIds()
  }))
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<LocalTaskEvent | null>(null)
  const [menuFor, setMenuFor] = useState<LocalTaskEvent | null>(null)
  const [removing, setRemoving] = useState<LocalTaskEvent | null>(null)
  const [busy, setBusy] = useState(false)
  const [showSystemRecords, setShowSystemRecords] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const body = draft.trim()
    if (!body || busy) {
      return
    }
    setBusy(true)
    const outcome = editing
      ? await sendLocalTaskWrite(ids.edit, { eventId: editing.id, body }, props.api.editComment)
      : await sendLocalTaskWrite(ids.add, { taskId: props.taskId, body }, props.api.addComment)
    setBusy(false)
    setError(localTaskWriteMessage(copy, outcome))
    if (outcome.kind === 'ok') {
      setDraft('')
      setEditing(null)
      props.onChanged()
    }
  }

  const remove = async (event: LocalTaskEvent) => {
    setRemoving(null)
    const outcome = await sendLocalTaskWrite(
      ids.remove,
      { eventId: event.id },
      props.api.removeComment
    )
    setError(localTaskWriteMessage(copy, outcome))
    if (outcome.kind === 'ok') {
      props.onChanged()
    }
  }

  const ordered = [...events]
    .filter((event) => event.kind !== 'turn-ended')
    .sort((a, b) => a.createdAt - b.createdAt)
  const systemCount = ordered.filter((event) => event.kind !== 'comment').length
  return (
    <View>
      <Text style={localTaskStyles.sectionLabel}>{copy.activity}</Text>
      {/* System records sit folded in one line above the conversation (m4). */}
      {systemCount > 0 ? (
        <Pressable
          onPress={() => setShowSystemRecords((shown) => !shown)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showSystemRecords }}
          style={styles.systemToggle}
        >
          {showSystemRecords ? (
            <ChevronDown size={14} color={colors.textMuted} />
          ) : (
            <ChevronRight size={14} color={colors.textMuted} />
          )}
          <Text style={localTaskStyles.meta}>
            {copy.systemRecords} {systemCount} · {showSystemRecords ? page.collapse : page.expand}
          </Text>
        </Pressable>
      ) : null}
      {showSystemRecords
        ? ordered
            .filter((event) => event.kind !== 'comment')
            .map((event) => {
              const line = describeLocalTaskEvent(copy, event, props.statuses, props.tasksById)
              return (
                <View key={event.id} style={styles.entry}>
                  <View style={styles.dot} />
                  <Text style={styles.entryText}>
                    {line.actor ? `${line.actor} ` : ''}
                    {line.text}{' '}
                    <Text style={localTaskStyles.meta}>
                      {formatLocalTaskAgo(copy, event.createdAt, props.now)}
                    </Text>
                  </Text>
                </View>
              )
            })
        : null}
      {ordered
        .filter((event) => event.kind === 'comment')
        .map((event) => {
          const line = describeLocalTaskEvent(copy, event, props.statuses, props.tasksById)
          return (
            <Pressable
              key={event.id}
              style={styles.entry}
              disabled={
                event.kind !== 'comment' ||
                props.readOnly ||
                isLocalTaskProgressPayload(event.payload)
              }
              onLongPress={() => setMenuFor(event)}
              delayLongPress={350}
            >
              <View style={styles.dot} />
              <View style={styles.entryMain}>
                <Text style={styles.entryText}>
                  {line.actor ? (
                    <>
                      <Text style={styles.entrySource}>{line.actor}</Text>{' '}
                    </>
                  ) : null}
                  {line.text}{' '}
                  <Text style={localTaskStyles.meta}>
                    {formatLocalTaskAgo(copy, event.createdAt, props.now)}
                    {event.editedAt ? ` · ${copy.edited}` : ''}
                  </Text>
                </Text>
                {event.kind === 'comment' && event.body ? (
                  <View style={styles.bubble}>
                    {isLocalTaskProgressPayload(event.payload) ? (
                      <MobileMarkdown content={event.body} />
                    ) : (
                      <Text style={localTaskStyles.body}>{event.body}</Text>
                    )}
                  </View>
                ) : null}
              </View>
            </Pressable>
          )
        })}
      {eventsError && props.canRead ? (
        <Pressable onPress={retry} accessibilityRole="button" style={styles.error}>
          <Text style={localTaskStyles.errorText}>
            {copy.eventsLoadFailed} · {copy.retry}
          </Text>
        </Pressable>
      ) : null}
      {error ? <Text style={[localTaskStyles.errorText, styles.error]}>{error}</Text> : null}
      {props.readOnly ? null : (
        <View>
          {editing ? (
            <View style={styles.editingRow}>
              <Pencil size={12} color={colors.textMuted} />
              <Text style={localTaskStyles.meta}>{copy.editComment}</Text>
              <View style={localTaskStyles.topBarSpacer} />
              <Pressable
                onPress={() => {
                  setEditing(null)
                  setDraft('')
                }}
                accessibilityRole="button"
                accessibilityLabel={copy.cancel}
                hitSlop={8}
              >
                <X size={14} color={colors.textMuted} />
              </Pressable>
            </View>
          ) : null}
          <View style={styles.composer}>
            <TextInput
              style={[localTaskStyles.bareInput, styles.composerInput]}
              value={draft}
              onChangeText={setDraft}
              placeholder={copy.commentPlaceholder}
              placeholderTextColor={colors.textMuted}
              multiline
            />
            <Pressable
              style={[styles.sendButton, (!draft.trim() || busy) && localTaskStyles.disabled]}
              onPress={() => void submit()}
              disabled={!draft.trim() || busy}
              accessibilityRole="button"
              accessibilityLabel={copy.send}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <Send size={16} color={colors.textPrimary} />
              )}
            </Pressable>
          </View>
        </View>
      )}
      <ActionSheetModal
        visible={menuFor !== null}
        actions={[
          {
            label: copy.editComment,
            icon: Pencil,
            onPress: () => {
              setEditing(menuFor)
              setDraft(menuFor?.body ?? '')
            }
          },
          {
            label: copy.deleteComment,
            icon: Trash2,
            destructive: true,
            onPress: () => setRemoving(menuFor)
          }
        ]}
        onClose={() => setMenuFor(null)}
      />
      <ConfirmModal
        visible={removing !== null}
        title={copy.deleteCommentConfirm}
        confirmLabel={copy.delete}
        cancelLabel={copy.cancel}
        destructive
        onConfirm={() => removing && void remove(removing)}
        onCancel={() => setRemoving(null)}
      />
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  systemToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm
  },
  entry: { flexDirection: 'row', gap: spacing.sm, paddingVertical: 6 },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.textMuted,
    marginTop: 6
  },
  entryMain: { flex: 1, gap: 6 },
  entryText: { color: colors.textSecondary, fontSize: typography.metaSize + 1, lineHeight: 19 },
  entrySource: { color: colors.textPrimary, fontWeight: '600' },
  bubble: {
    backgroundColor: colors.bgPanel,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.surface,
    padding: spacing.md
  },
  error: { marginTop: spacing.sm },
  editingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.sm
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 140,
    backgroundColor: colors.bgPanel,
    borderRadius: radii.floating,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center'
  }
}))
