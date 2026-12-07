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

  it('files a second session under the project the first confirm made for the same repo', () => {
    const db = LocalTasksDatabase.openTransient()
    const service = new LocalTasksService(db, () => 1_000)
    const pending = (paneKey: string, title: string) =>
      db.transaction(() =>
        insertLocalTaskRecommendation(
          db,
          {
            session: {
              hostId: 'local',
              worktreeId: 'repo::/work/shop',
              surface: 'terminal',
              paneKey
            },
            state: 'pending',
            origin: 'auto',
            draft: {
              kind: 'new',
              task: { title, description: '' },
              projectId: null,
              newProject: { name: 'Shop', prefix: 'SHOP', repoId: 'repo' },
              parentId: null,
              reason: ''
            }
          },
          1_000
        )
      )
    const rows = [pending('tab:a', 'Export orders'), pending('tab:b', 'Refund flow')]

    const results = rows.map((row) =>
      service.recommendations.confirm(
        { clientOperationId: row.id, id: row.id, expectedRevision: 0, draft: row.draft! },
        'desktop'
      )
    )

    expect(results).toMatchObject([
      { ok: true, outcome: 'linked' },
      { ok: true, outcome: 'linked' }
    ])
    const projects = service.listProjects().projects
    expect(projects.map((project) => [project.name, project.repos])).toEqual([['Shop', ['repo']]])
    expect(
      service
        .listTasks()
        .tasks.map((task) => [task.title, task.projectId])
        .sort()
    ).toEqual([
      ['Export orders', projects[0].id],
      ['Refund flow', projects[0].id]
    ])
    service.execution.dispose()
    db.close()
  })
})
