import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import type { Worktree } from '../../../../shared/worktree/types'

/** A member's checkout compares against the ref its branch was made from, unless a base was picked for it. */
export function withMemberComparisonBase<T extends Worktree>(
  checkout: T | undefined,
  { baseRef }: Pick<TaskFolderMemberCheckout, 'baseRef'>
): T | undefined {
  return checkout && baseRef && !checkout.baseRef?.trim() ? { ...checkout, baseRef } : checkout
}
