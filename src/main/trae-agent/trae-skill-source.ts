import { join, type posix } from 'node:path'
import type { SkillProvider } from '../../shared/skills/discovery/skills'
import { traeHomeDir } from './trae-home-paths'

/** `$TRAE_HOME/skills`; a path adapter describes another host, whose environment is not readable here. */
export function traeCliSkillSource(
  home: string,
  otherHostPath?: Pick<typeof posix, 'join'>
): [
  id: string,
  label: string,
  path: string,
  kind: 'home',
  providers: SkillProvider[],
  owner: 'trae'
] {
  const path = otherHostPath
    ? otherHostPath.join(home, '.trae', 'skills')
    : join(traeHomeDir(process.env, home), 'skills')
  return ['home-trae-cli', 'TRAE CLI home', path, 'home', ['agent-skills'], 'trae']
}
