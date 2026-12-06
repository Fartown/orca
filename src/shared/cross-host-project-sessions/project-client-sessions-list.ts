import type { ProjectCollabSession } from './project-session-pull'

type ClientProjectMatchSource = ProjectCollabSession['dboxMatches'][number]['matchSource']

export type ProjectClientSessionsListResult = {
  clients: {
    installationId: string
    receivedAt: number
    status: 'live' | 'stale_offline'
    matchSource: ClientProjectMatchSource
    moreSessions: boolean
    takesProjectMail?: boolean
    sessions: (Omit<ProjectCollabSession, 'miniMemberRef' | 'dboxMatches'> & {
      matchSource: ClientProjectMatchSource
    })[]
  }[]
}
