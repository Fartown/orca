import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  NumberField,
  SettingsRow,
  SettingsSwitchRow
} from '@/components/settings/form-controls/SettingsFormControls'
import {
  SettingsGroup,
  SettingsGroupNestedRows
} from '@/components/settings/section-layout/SettingsGroup'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  BOT_WAKE_MAX_DELAY_SECONDS,
  BOT_WAKE_MIN_DELAY_SECONDS,
  SESSION_STOP_KINDS,
  SessionStatusBotWakeViewSchema,
  type SessionStatusBotWakeSetInput,
  type SessionStatusBotWakeView,
  type SessionStopKind
} from '../../../shared/session-status-bot-wake/bot-wake-settings'

async function callBotWake(
  change?: SessionStatusBotWakeSetInput
): Promise<SessionStatusBotWakeView> {
  const response = await window.api.runtime.call(
    change
      ? { method: 'sessionStatusBotWake.set', params: change }
      : { method: 'sessionStatusBotWake.get' }
  )
  if (!response.ok) {
    throw new Error(response.error.message)
  }
  return SessionStatusBotWakeViewSchema.parse(response.result)
}

function triggerLabel(kind: SessionStopKind, t: Translate): string {
  switch (kind) {
    case 'needs-input':
      return t('sessionStatusBotWake.settings.triggerNeedsInput', 'Waiting for your input')
    case 'turn-finished':
      return t('sessionStatusBotWake.settings.triggerFinished', 'Finished its turn')
    case 'errored':
      return t('sessionStatusBotWake.settings.triggerErrored', 'Stopped with an error')
  }
}

const MIN_DELAY_MINUTES = Math.ceil((BOT_WAKE_MIN_DELAY_SECONDS / 60) * 10) / 10
const MAX_DELAY_MINUTES = BOT_WAKE_MAX_DELAY_SECONDS / 60

function toSeconds(minutes: number): number {
  return Math.max(BOT_WAKE_MIN_DELAY_SECONDS, Math.round(minutes * 60))
}

function toMinutes(seconds: number): number {
  return Math.round((seconds / 60) * 10) / 10
}

function QuietHoursTime({
  value,
  label,
  disabled,
  onCommit
}: {
  value: string
  label: string
  disabled: boolean
  onCommit: (value: string) => void
}): React.JSX.Element {
  return (
    <Input
      type="time"
      className="h-7 w-28"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        if (/^\d{2}:\d{2}$/.test(event.target.value)) {
          onCommit(event.target.value)
        }
      }}
    />
  )
}

/** The choices of the Orca this window runs in: it watches its own sessions and mails its own bot. */
export function SessionStatusBotWakeSettings(): React.JSX.Element {
  const t = useTranslate()
  const [view, setView] = useState<SessionStatusBotWakeView | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    void callBotWake().then(
      (current) => {
        if (active) {
          setView(current)
        }
      },
      () => {
        if (active) {
          setFailed(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [])

  const save = (change: SessionStatusBotWakeSetInput): void => {
    setFailed(false)
    void callBotWake(change).then(setView, () => setFailed(true))
  }

  const settings = view?.settings
  const bots = view?.bots ?? []
  const loading = !settings
  const botKnown = bots.some((bot) => bot.id === settings?.botId)
  const quietHours = settings?.quietHours

  return (
    <div className="space-y-6">
      <SettingsGroup>
        <SettingsSwitchRow
          label={t('sessionStatusBotWake.settings.enable', 'Tell a bot about stopped sessions')}
          description={
            botKnown
              ? t(
                  'sessionStatusBotWake.settings.enableHelp',
                  'When a session you opened waits for input, finishes or fails, and you have not looked at it by the end of its delay, the bot gets one short note in its Home chat. Sessions started by bots or by other agents are left out.'
                )
              : t(
                  'sessionStatusBotWake.settings.enableNeedsBot',
                  'Choose a bot below before turning this on.'
                )
          }
          checked={settings?.enabled ?? false}
          disabled={loading || (!botKnown && !settings.enabled)}
          onChange={() => save({ enabled: !settings?.enabled })}
        />
        <SettingsRow
          label={t('sessionStatusBotWake.settings.bot', 'Bot')}
          description={
            bots.length === 0 && !loading
              ? t(
                  'sessionStatusBotWake.settings.noBots',
                  'There are no bots on this computer yet. Create one first.'
                )
              : t(
                  'sessionStatusBotWake.settings.botHelp',
                  'The note goes to this bot’s Home chat; the bot decides what to do with it.'
                )
          }
          control={
            <Select
              value={botKnown ? (settings?.botId ?? '') : ''}
              disabled={loading || bots.length === 0}
              onValueChange={(botId) => save({ botId })}
            >
              <SelectTrigger
                size="sm"
                className="w-56 max-w-full"
                aria-label={t('sessionStatusBotWake.settings.bot', 'Bot')}
              >
                <SelectValue
                  placeholder={t('sessionStatusBotWake.settings.botPlaceholder', 'Choose a bot')}
                />
              </SelectTrigger>
              <SelectContent>
                {bots.map((bot) => (
                  <SelectItem key={bot.id} value={bot.id}>
                    {bot.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
        {failed ? (
          <p role="alert" className="py-2 text-xs text-destructive">
            {t(
              'sessionStatusBotWake.settings.failed',
              'These settings could not be read or saved. Try again.'
            )}
          </p>
        ) : null}
      </SettingsGroup>

      <SettingsGroup
        title={t('sessionStatusBotWake.settings.triggersTitle', 'What to tell the bot about')}
      >
        {SESSION_STOP_KINDS.map((kind) => {
          const on = settings?.triggers.includes(kind) ?? false
          return (
            <SettingsSwitchRow
              key={kind}
              label={triggerLabel(kind, t)}
              checked={on}
              disabled={loading}
              onChange={() =>
                save({
                  triggers: SESSION_STOP_KINDS.filter((candidate) =>
                    candidate === kind ? !on : settings?.triggers.includes(candidate)
                  )
                })
              }
            />
          )
        })}
      </SettingsGroup>

      <SettingsGroup title={t('sessionStatusBotWake.settings.timingTitle', 'Timing')}>
        <NumberField
          label={t(
            'sessionStatusBotWake.settings.attentionDelay',
            'Wait before telling about input or an error'
          )}
          description={t(
            'sessionStatusBotWake.settings.attentionDelayHelp',
            'Nothing is sent if you open the session or it moves on within this time.'
          )}
          value={settings ? toMinutes(settings.attentionDelaySeconds) : undefined}
          min={MIN_DELAY_MINUTES}
          max={MAX_DELAY_MINUTES}
          step={1}
          suffix={t('sessionStatusBotWake.settings.minutes', 'min')}
          disabled={loading}
          onChange={(minutes) => save({ attentionDelaySeconds: toSeconds(minutes) })}
        />
        <NumberField
          label={t(
            'sessionStatusBotWake.settings.finishedDelay',
            'Wait before telling about a finished turn'
          )}
          value={settings ? toMinutes(settings.finishedDelaySeconds) : undefined}
          min={MIN_DELAY_MINUTES}
          max={MAX_DELAY_MINUTES}
          step={1}
          suffix={t('sessionStatusBotWake.settings.minutes', 'min')}
          disabled={loading}
          onChange={(minutes) => save({ finishedDelaySeconds: toSeconds(minutes) })}
        />
        <SettingsSwitchRow
          label={t('sessionStatusBotWake.settings.quietHours', 'Quiet hours')}
          description={t(
            'sessionStatusBotWake.settings.quietHoursHelp',
            'Nothing is sent during these hours, by this computer’s clock. Sessions that stop meanwhile are told together when they end.'
          )}
          checked={quietHours?.enabled ?? false}
          disabled={loading}
          onChange={() =>
            quietHours && save({ quietHours: { ...quietHours, enabled: !quietHours.enabled } })
          }
        />
        {quietHours?.enabled ? (
          <SettingsGroupNestedRows>
            <SettingsRow
              label={t('sessionStatusBotWake.settings.quietHoursRange', 'From and until')}
              control={
                <div className="flex items-center gap-2">
                  <QuietHoursTime
                    value={quietHours.start}
                    label={t('sessionStatusBotWake.settings.quietHoursStart', 'Quiet hours start')}
                    disabled={loading}
                    onCommit={(start) => save({ quietHours: { ...quietHours, start } })}
                  />
                  <span className="text-xs text-muted-foreground">–</span>
                  <QuietHoursTime
                    value={quietHours.end}
                    label={t('sessionStatusBotWake.settings.quietHoursEnd', 'Quiet hours end')}
                    disabled={loading}
                    onCommit={(end) => save({ quietHours: { ...quietHours, end } })}
                  />
                </div>
              }
            />
          </SettingsGroupNestedRows>
        ) : null}
      </SettingsGroup>
    </div>
  )
}
