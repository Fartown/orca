import { describe, expect, it } from 'vitest'
// Why a value import: the Bun runner only moves SQLite tests to Node when they import this directly.
import { LocalTasksDatabase } from '../local-tasks-database'
import { LocalTasksService } from '../local-tasks-service'
import { insertLocalTaskRecommendation } from './local-task-recommendation-store'

describe('confirming a session recommendation', () => {
  it('creates one task and one link when two devices confirm the same recommendation', () => {
    const db = LocalTasksDatabase.openTransient()
    const service = new LocalTasksService(db, () => 1_000)
    const project = service.createProject({ clientOperationId: 'p', name: 'Shop', prefix: 'SHOP' })
    if (!project.ok) {
      throw new Error(project.code)
    }
    const row = db.transaction(() =>
      insertLocalTaskRecommendation(
        db,
        {
          session: {
            hostId: 'local',
            worktreeId: 'repo::/work/shop',
            surface: 'terminal',
            paneKey: 'tab:leaf'
          },
          state: 'pending',
          origin: 'auto',
          draft: {
            kind: 'new',
            task: { title: 'Export orders by date', description: '' },
            projectId: project.project.id,
            parentId: null,
            reason: ''
          }
        },
        1_000
      )
    )
    const confirm = (clientOperationId: string) =>
      service.recommendations.confirm(
        { clientOperationId, id: row.id, expectedRevision: 0, draft: row.draft! },
        'desktop'
      )

    const phone = confirm('from-phone')
    const desktop = confirm('from-desktop')

    expect(phone).toMatchObject({ ok: true, outcome: 'linked' })
    if (!phone.ok || phone.outcome !== 'linked') {
      throw new Error('first confirm did not link')
    }
    expect(desktop).toEqual({
      ok: true,
      outcome: 'already',
      taskId: phone.taskId,
      linkId: phone.linkId
    })
    expect(confirm('from-phone')).toEqual(phone)
    expect(service.listTasks().tasks.map((task) => task.title)).toEqual(['Export orders by date'])
    const links = service.execution.listLinks()
    expect(links.sessions.map((link) => [link.taskId, link.paneKey, link.linkedVia])).toEqual([
      [phone.taskId, 'tab:leaf', 'recommend']
    ])
    expect(links.workspaces.map((link) => [link.taskId, link.worktreeId])).toEqual([
      [phone.taskId, 'repo::/work/shop']
    ])
    expect(service.recommendations.list().recommendations).toMatchObject([
      { id: row.id, state: 'linked', taskId: phone.taskId }
    ])
    service.execution.dispose()
    db.close()
  })
})
