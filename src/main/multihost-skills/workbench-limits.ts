import { WORKBENCH_MAX_FILES } from '../../shared/multihost-skills/workbench-contract'
import { SKILL_PACKAGE_OBSERVATION_LIMITS } from '../skills/package-archive/skill-package-identity'

export const limits = {
  ...SKILL_PACKAGE_OBSERVATION_LIMITS,
  maximumFiles: WORKBENCH_MAX_FILES,
  maximumEntries: WORKBENCH_MAX_FILES * 2
}
