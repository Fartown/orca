import type {
  WorkbenchSkill,
  WorkbenchPlacement
} from '../../../shared/multihost-skills/workbench-contract'
import type { Translate } from '@/i18n/use-translate'
import { callSkillHost } from './skill-host-client'
import type { SkillLocation } from './skill-workbench-state'

export async function changeEnabled(
  location: SkillLocation,
  skill: WorkbenchSkill,
  managed: boolean,
  t: Translate,
  p?: WorkbenchPlacement
) {
  const { name } = skill
  const scope = location.scope
  if (!p) {
    const expectedVersion = skill.version ?? skill.parkedVersion
    if (!managed || !expectedVersion) {
      return
    }
    await callSkillHost(
      location.host,
      {
        scope,
        action: 'setShared',
        name,
        expectedVersion,
        enabled: skill.sharedEnabled === false
      },
      location.workspaceId
    )
  } else if (p.runtime && p.runtime.state !== 'unknown') {
    if (!p.runtime.path) {
      throw new Error(t('multihostSkills.verifyFailed', 'Agent did not confirm this change.'))
    }
    const enabled = p.runtime.state === 'disabled'
    const result = await callSkillHost(
      location.host,
      { scope, action: 'setAgent', name, agent: p.agent, expectedPath: p.runtime.path, enabled },
      location.workspaceId
    )
    if (result.state !== (enabled ? 'enabled' : 'disabled')) {
      throw new Error(t('multihostSkills.verifyFailed', 'Agent did not confirm this change.'))
    }
  } else {
    if (!managed || !p.toggleToken) {
      throw new Error(
        t(
          'multihostSkills.upgrade',
          'Read-only inventory. Update Orca on this host to manage packages.'
        )
      )
    }
    await callSkillHost(
      location.host,
      {
        scope,
        action: 'toggle',
        expectedToken: p.toggleToken,
        name,
        agent: p.agent,
        enabled: p.state === 'absent' || p.state === 'disabled-copy'
      },
      location.workspaceId
    )
  }
}
