import { withDboxProjectReplyAuthority } from './project-dbox-reply-authority'
import { withMiniProjectReplyAuthority } from './project-mini-reply-authority'
import { replyToProjectMail } from './project-reply-mail'

export async function replyToAuthorizedProjectMail(
  args: Omit<Parameters<typeof replyToProjectMail>[0], 'withCurrent'>
) {
  const { runtime } = args
  let miniEnvironment: string | undefined
  const result = await replyToProjectMail({
    ...args,
    withCurrent: (thread, commit) => {
      const use = (recipient: { to: string; location: { workspaceId: string } }) =>
        commit({
          memberRef: thread.binding[thread.side].memberRef,
          address: recipient.to,
          grantRevision: thread.binding.grantRevision,
          workspaceId: recipient.location.workspaceId
        })
      if (thread.side === 'dbox') {
        return withDboxProjectReplyAuthority(runtime, thread, use)
      }
      miniEnvironment = thread.pairing.environmentId
      return withMiniProjectReplyAuthority(runtime, thread, use)
    }
  })
  if (miniEnvironment) {
    const { wakeProjectClientSessionRelay } = await import('./project-client-session-relay')
    wakeProjectClientSessionRelay(runtime, miniEnvironment)
  }
  return result
}
