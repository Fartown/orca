import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// Why a value import: the Bun runner only moves SQLite tests to Node when they import this directly.
import SyncDatabase from '../sqlite/sync-database'
import { workspaceIdentityKey } from './local-task-link-rows'
import { getLocalTasksDatabasePath, LocalTasksDatabase } from './local-tasks-database'
import { LOCAL_TASKS_SCHEMA_VERSION } from './local-tasks-schema'
import { LocalTasksService } from './local-tasks-service'
import { LOCAL_TASK_RECOMMENDATION_V10_COLUMNS } from './session-recommendation/local-task-recommendation-schema'

// The library exactly as the slice-1 build created it (commit 6971551474), frozen here.
const SLICE_1_SCHEMA = `
CREATE TABLE IF NOT EXISTS local_task_meta (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  task_host_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS local_task_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  orca_project_id TEXT NOT NULL UNIQUE,
  default_repo_id TEXT,
  last_execution_host_id TEXT,
  next_number INTEGER NOT NULL,
  rule_start_moves INTEGER NOT NULL,
  rule_pr_merged_completes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS local_task_project_prefixes (
  prefix TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES local_task_projects(id) ON DELETE CASCADE,
  is_current INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS local_task_project_prefixes_project
  ON local_task_project_prefixes(project_id);
CREATE TABLE IF NOT EXISTS local_task_statuses (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES local_task_projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS local_task_statuses_project ON local_task_statuses(project_id);
CREATE TABLE IF NOT EXISTS local_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES local_task_projects(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  criteria TEXT NOT NULL,
  status_id TEXT NOT NULL REFERENCES local_task_statuses(id),
  priority INTEGER NOT NULL,
  parent_id TEXT REFERENCES local_tasks(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  UNIQUE (project_id, number)
);
CREATE INDEX IF NOT EXISTS local_tasks_parent ON local_tasks(parent_id);
CREATE TABLE IF NOT EXISTS local_task_aliases (
  alias TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES local_tasks(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS local_task_labels (
  task_id TEXT NOT NULL REFERENCES local_tasks(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  PRIMARY KEY (task_id, label)
);
CREATE TABLE IF NOT EXISTS local_task_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES local_tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  body TEXT,
  payload TEXT,
  created_at INTEGER NOT NULL,
  edited_at INTEGER
);
CREATE INDEX IF NOT EXISTS local_task_events_task ON local_task_events(task_id, created_at);
CREATE TABLE IF NOT EXISTS local_task_workspaces (
  task_id TEXT PRIMARY KEY REFERENCES local_tasks(id) ON DELETE CASCADE,
  host_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  instance_id TEXT,
  worktree_id TEXT,
  folder_workspace_id TEXT,
  repo_id TEXT,
  branch_snapshot TEXT,
  name_snapshot TEXT,
  host_label_snapshot TEXT,
  linked_via TEXT NOT NULL,
  linked_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS local_task_workspaces_instance
  ON local_task_workspaces(host_id, instance_id) WHERE instance_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS local_task_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES local_tasks(id) ON DELETE CASCADE,
  host_id TEXT NOT NULL,
  worktree_id TEXT,
  instance_id TEXT,
  surface TEXT NOT NULL,
  tab_id TEXT,
  pane_key TEXT UNIQUE,
  session_id TEXT,
  provider_session TEXT,
  agent TEXT,
  linked_via TEXT NOT NULL,
  opened_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS local_task_sessions_task ON local_task_sessions(task_id);
CREATE TABLE IF NOT EXISTS local_task_attention_state (
  item_key TEXT PRIMARY KEY,
  seen_at INTEGER,
  snoozed_until INTEGER
);
CREATE TABLE IF NOT EXISTS local_task_pending_replies (
  id TEXT PRIMARY KEY,
  task_session_id TEXT NOT NULL REFERENCES local_task_sessions(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  text TEXT NOT NULL,
  state TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE TABLE IF NOT EXISTS local_task_mutation_receipts (
  client_operation_id TEXT PRIMARY KEY,
  result TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS local_task_preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

// Two tasks a slice-1 build linked to one worktree, a seen mark that names no session, and a last
// host on a paired server.
const SLICE_1_ROWS = `
INSERT INTO local_task_projects VALUES ('p', 'Shop', 'orca-shop', NULL, 'runtime:env-1', 3, 1, 1, 1, 1, 0);
INSERT INTO local_task_project_prefixes VALUES ('SHOP', 'p', 1, 1);
INSERT INTO local_task_statuses VALUES ('todo', 'p', 'unstarted', 'Todo', 'gray', 0),
  ('doing', 'p', 'started', 'Doing', 'yellow', 0);
INSERT INTO local_tasks VALUES ('t1', 'p', 1, 'One', '', '[]', 'todo', 0, NULL, 1, 1, 0);
INSERT INTO local_tasks VALUES ('t2', 'p', 2, 'Two', '', '[]', 'todo', 0, NULL, 1, 1, 0);
INSERT INTO local_task_workspaces (task_id, host_id, kind, worktree_id, linked_via, linked_at)
  VALUES ('t1', 'local', 'git-worktree', 'repo::/work/shop', 'start', 1),
         ('t2', 'local', 'git-worktree', 'repo::/work/shop', 'manual', 2);
INSERT INTO local_task_attention_state (item_key, seen_at) VALUES ('tab:leaf@1', 1);
`

const SHOP_WORKTREE = 'repo::/work/shop'
const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function sliceOneLibrary(stampedVersion: number): string {
  const directory = mkdtempSync(join(tmpdir(), 'local-tasks-schema-'))
  directories.push(directory)
  const path = getLocalTasksDatabasePath('profile', directory)
  mkdirSync(dirname(path), { recursive: true })
  const old = new SyncDatabase(path)
  old.exec(SLICE_1_SCHEMA)
  old.exec(SLICE_1_ROWS)
  if (stampedVersion === 2) {
    // What the v2 build did to it: receipt columns only, then stamped 2.
    old.exec(`ALTER TABLE local_task_mutation_receipts ADD COLUMN method TEXT NOT NULL DEFAULT '';
      ALTER TABLE local_task_mutation_receipts ADD COLUMN params_hash TEXT NOT NULL DEFAULT '';`)
  }
  old.pragma(`user_version = ${stampedVersion}`)
  old.close()
  return directory
}

// What the slice-2 build (v3) left: one Orca project per task project, replies, a paired server's links.
const SLICE_2_ROWS = `
INSERT INTO local_task_sessions (id, task_id, host_id, worktree_id, surface, tab_id, pane_key,
  linked_via, opened_at)
  VALUES ('s-local', 't1', 'local', 'repo::/work/shop', 'terminal', 'tab-1', 'tab-1:leaf-1', 'start', 1),
         ('s-server', 't2', 'runtime:env-1', NULL, 'host-published', 'web-terminal-x', NULL, 'start', 1);
INSERT INTO local_task_workspaces (task_id, host_id, kind, identity_key, worktree_id, linked_via, linked_at)
  VALUES ('t2', 'runtime:env-1', 'git-worktree', 'runtime:env-1|srv', 'repo::/srv/shop', 'start', 2);
INSERT INTO local_task_attention_state (item_key, task_session_id, seen_at, created_at)
  VALUES ('tab-1:leaf-1@5', 's-local', 5, 5), ('server@5', 's-server', 5, 5);
INSERT INTO local_task_pending_replies (id, task_session_id, item_key, text, state, source, created_at)
  VALUES ('r', 's-local', 'tab-1:leaf-1@5', 'Go', 'waiting', 'mobile', 1);
`

function libraryAt(stampedVersion: number): string {
  const directory = sliceOneLibrary(stampedVersion)
  if (stampedVersion === 3) {
    // Opening it once as v3 would need the v3 build; its upgrade of a slice-1 file is the same steps.
    const path = getLocalTasksDatabasePath('profile', directory)
    const old = new SyncDatabase(path)
    old.exec(`ALTER TABLE local_task_mutation_receipts ADD COLUMN method TEXT NOT NULL DEFAULT '';
      ALTER TABLE local_task_mutation_receipts ADD COLUMN params_hash TEXT NOT NULL DEFAULT '';
      ALTER TABLE local_task_workspaces ADD COLUMN identity_key TEXT NOT NULL DEFAULT '';
      DELETE FROM local_task_workspaces WHERE task_id = 't2';
      DROP TABLE local_task_attention_state;
      CREATE TABLE local_task_attention_state (
        item_key TEXT PRIMARY KEY,
        task_session_id TEXT NOT NULL REFERENCES local_task_sessions(id) ON DELETE CASCADE,
        seen_at INTEGER, snoozed_until INTEGER, created_at INTEGER NOT NULL);
      ALTER TABLE local_task_pending_replies ADD COLUMN source TEXT NOT NULL DEFAULT 'desktop';`)
    old.prepare("UPDATE local_task_workspaces SET identity_key = ? WHERE task_id = 't1'").run(
      workspaceIdentityKey({
        hostId: 'local',
        kind: 'git-worktree',
        instanceId: null,
        worktreeId: SHOP_WORKTREE,
        folderWorkspaceId: null
      })
    )
    old.exec(SLICE_2_ROWS)
    old.pragma('user_version = 3')
    old.close()
  }
  return directory
}

describe('local tasks schema upgrade', () => {
  it('upgrades v7 pane uniqueness without losing native sessions or their attention marks', () => {
    const directory = mkdtempSync(join(tmpdir(), 'local-tasks-v7-'))
    directories.push(directory)
    const db = LocalTasksDatabase.open('profile', directory)
    const service = new LocalTasksService(db, () => 1_000)
    const project = service.createProject({
      clientOperationId: 'project',
      name: 'Shop',
      prefix: 'SHOP'
    })
    if (!project.ok) {
      throw new Error(project.code)
    }
    const created = service.createTask(
      { clientOperationId: 'task', projectId: project.project.id, title: 'Native task' },
      'desktop'
    )
    if (!created.ok) {
      throw new Error(created.code)
    }
    expect(
      service.execution.linkWorkspace(
        {
          clientOperationId: 'workspace',
          taskId: created.task.id,
          hostId: 'local',
          kind: 'git-worktree',
          worktreeId: SHOP_WORKTREE,
          linkedVia: 'manual'
        },
        'desktop'
      ).ok
    ).toBe(true)
    const native = service.execution.recordSession(
      {
        clientOperationId: 'session',
        taskId: created.task.id,
        hostId: 'local',
        surface: 'terminal',
        paneKey: 'tab:leaf',
        linkedVia: 'start'
      },
      'desktop'
    )
    if (!native.ok) {
      throw new Error(native.code)
    }
    db.prepare(
      'INSERT INTO local_task_attention_state (item_key, task_session_id, seen_at, created_at) VALUES (?, ?, 1, 1)'
    ).run('tab:leaf@1', native.session.id)
    service.execution.dispose()
    db.close()
    const raw = new SyncDatabase(getLocalTasksDatabasePath('profile', directory))
    raw.pragma('foreign_keys = OFF')
    raw.exec(`CREATE TABLE local_task_sessions_v7 (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES local_tasks(id) ON DELETE CASCADE,
      host_id TEXT NOT NULL, worktree_id TEXT, instance_id TEXT, surface TEXT NOT NULL,
      tab_id TEXT, pane_key TEXT UNIQUE, session_id TEXT, provider_session TEXT, agent TEXT,
      linked_via TEXT NOT NULL, opened_at INTEGER NOT NULL);
      INSERT INTO local_task_sessions_v7 SELECT id, task_id, host_id, worktree_id, instance_id,
        surface, tab_id, pane_key, session_id, provider_session, agent, linked_via, opened_at
        FROM local_task_sessions;
      DROP TABLE local_task_sessions;
      ALTER TABLE local_task_sessions_v7 RENAME TO local_task_sessions;`)
    raw.pragma('user_version = 7')
    raw.close()

    const upgraded = LocalTasksDatabase.open('profile', directory)
    const updated = new LocalTasksService(upgraded, () => 2_000)
    expect(updated.execution.listLinks().sessions).toEqual([native.session])
    expect(
      upgraded.prepare('SELECT task_session_id FROM local_task_attention_state').get()
    ).toEqual({ task_session_id: native.session.id })
    expect(upgraded.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    const origin = {
      installationId: '11111111-1111-4111-8111-111111111111',
      hostId: 'ssh:build',
      hostLabel: 'Build server'
    }
    const external = updated.execution.recordSession(
      {
        clientOperationId: 'external',
        taskId: created.task.id,
        hostId: 'ssh:build',
        worktreeId: 'folder:folder-on-build',
        surface: 'terminal',
        paneKey: 'tab:leaf',
        linkedVia: 'manual',
        executionOrigin: origin
      },
      'desktop'
    )
    expect(external).toMatchObject({ ok: true, session: { executionOrigin: origin } })
    updated.execution.dispose()
    upgraded.close()

    const reopened = LocalTasksDatabase.open('profile', directory)
    const reader = new LocalTasksService(reopened, () => 3_000)
    expect(reader.execution.listLinks().sessions).toContainEqual(
      expect.objectContaining({ executionOrigin: origin, worktreeId: 'folder:folder-on-build' })
    )
    expect(reopened.prepare('PRAGMA user_version').get()).toEqual({ user_version: 10 })
    reader.execution.dispose()
    reopened.close()
  })

  it('adds v9 session recommendations to a v8 library without touching what it held', () => {
    const directory = mkdtempSync(join(tmpdir(), 'local-tasks-v8-'))
    directories.push(directory)
    const db = LocalTasksDatabase.open('profile', directory)
    const service = new LocalTasksService(db, () => 1_000)
    const project = service.createProject({ clientOperationId: 'p', name: 'Shop', prefix: 'SHOP' })
    if (!project.ok) {
      throw new Error(project.code)
    }
    const task = service.createTask(
      { clientOperationId: 't', projectId: project.project.id, title: 'Export' },
      'desktop'
    )
    if (!task.ok) {
      throw new Error(task.code)
    }
    const workspace = {
      clientOperationId: 'w',
      taskId: task.task.id,
      hostId: 'local',
      kind: 'git-worktree' as const,
      worktreeId: SHOP_WORKTREE,
      linkedVia: 'start' as const
    }
    expect(service.execution.linkWorkspace(workspace, 'desktop').ok).toBe(true)
    const session = { taskId: task.task.id, hostId: 'local', surface: 'terminal' as const }
    const start = { ...session, paneKey: 'tab:leaf', linkedVia: 'start' as const }
    expect(
      service.execution.recordSession({ clientOperationId: 's', ...start }, 'desktop').ok
    ).toBe(true)
    const before = {
      projects: service.listProjects(),
      tasks: service.listTasks(),
      links: service.execution.listLinks()
    }
    service.execution.dispose()
    db.close()
    const raw = new SyncDatabase(getLocalTasksDatabasePath('profile', directory))
    raw.exec('DROP TABLE local_task_session_recommendations')
    raw.pragma('user_version = 8')
    raw.close()

    const upgraded = LocalTasksDatabase.open('profile', directory)
    const reader = new LocalTasksService(upgraded, () => 2_000)
    expect(upgraded.prepare('PRAGMA user_version').get()).toEqual({ user_version: 10 })
    expect({
      projects: reader.listProjects(),
      tasks: reader.listTasks(),
      links: reader.execution.listLinks()
    }).toEqual(before)
    expect(
      upgraded
        .prepare(
          "SELECT name FROM sqlite_master WHERE tbl_name = 'local_task_session_recommendations' ORDER BY name"
        )
        .all()
    ).toEqual([
      { name: 'local_task_session_recommendations' },
      { name: 'local_task_session_recommendations_pane' },
      { name: 'local_task_session_recommendations_session' },
      { name: 'local_task_session_recommendations_state' },
      { name: 'sqlite_autoindex_local_task_session_recommendations_1' }
    ])
    expect(reader.recommendations.list()).toEqual({
      recommendations: [],
      closed: [],
      summaries: []
    })
    reader.execution.dispose()
    upgraded.close()
  })

  it('gives a v9 library the session draft columns and keeps its recommendation rows', () => {
    const directory = mkdtempSync(join(tmpdir(), 'orca-local-tasks-v9-'))
    directories.push(directory)
    LocalTasksDatabase.open('profile', directory).close()
    const raw = new SyncDatabase(getLocalTasksDatabasePath('profile', directory))
    for (const column of LOCAL_TASK_RECOMMENDATION_V10_COLUMNS) {
      raw.exec(`ALTER TABLE local_task_session_recommendations DROP COLUMN ${column.split(' ')[0]}`)
    }
    raw.exec(`INSERT INTO local_task_session_recommendations
      (id, host_id, worktree_id, surface, pane_key, state, origin, turns, auto_used, generation,
       draft_json, edited_json, created_at, updated_at, revision)
      VALUES ('drafted', 'local', 'w', 'terminal', 'tab:a', 'pending', 'auto', 2, 1, 1,
              '{"kind":"new"}', '[]', 1, 1, 0),
             ('counting', 'local', 'w', 'terminal', 'tab:b', 'counting', 'auto', 1, 0, 0,
              NULL, '[]', 1, 1, 0)`)
    raw.pragma('user_version = 9')
    raw.close()

    const upgraded = LocalTasksDatabase.open('profile', directory)
    expect(upgraded.prepare('PRAGMA user_version').get()).toEqual({ user_version: 10 })
    expect(
      upgraded
        .prepare(
          'SELECT id, state, draft_source, title FROM local_task_session_recommendations ORDER BY id'
        )
        .all()
    ).toEqual([
      { id: 'counting', state: 'counting', draft_source: null, title: null },
      { id: 'drafted', state: 'pending', draft_source: 'model', title: null }
    ])
    upgraded.close()
  })

  it.each([1, 2, 3])('brings a library stamped v%i to the host-owned model', (stamped) => {
    const db = LocalTasksDatabase.open('profile', libraryAt(stamped))
    const service = new LocalTasksService(db, () => 1_000_000)
    const work = service.execution
    expect(db.prepare('PRAGMA user_version').get()).toEqual({
      user_version: LOCAL_TASKS_SCHEMA_VERSION
    })
    // The project's one Orca project became its first and default repo; its tasks and statuses stayed.
    expect(service.listProjects().projects).toMatchObject([
      {
        id: 'p',
        prefix: 'SHOP',
        repos: ['orca-shop'],
        defaultRepoId: 'orca-shop',
        rules: { prMergedMode: 'review', prMergedCompletes: false }
      }
    ])
    expect(service.listTasks().tasks.map((task) => task.ref)).toEqual(['SHOP-1', 'SHOP-2'])
    expect(db.prepare('SELECT last_execution_host_id FROM local_task_projects').all()).toEqual([
      { last_execution_host_id: null }
    ])
    // Only links to this Orca's own hosts remain; the earlier of two links to one worktree wins.
    expect(work.listLinks().workspaces.map((link) => [link.taskId, link.hostId])).toEqual([
      ['t1', 'local']
    ])
    expect(db.prepare('SELECT identity_key FROM local_task_workspaces').all()).toEqual([
      {
        identity_key: workspaceIdentityKey({
          hostId: 'local',
          kind: 'git-worktree',
          instanceId: null,
          worktreeId: SHOP_WORKTREE,
          folderWorkspaceId: null
        })
      }
    ])
    expect(work.listLinks().sessions.map((session) => session.id)).toEqual(
      stamped === 3 ? ['s-local'] : []
    )
    expect(
      db.prepare('SELECT item_key FROM local_task_attention_state ORDER BY item_key').all()
    ).toEqual(stamped === 3 ? [{ item_key: 'tab-1:leaf-1@5' }] : [])
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE name = 'local_task_pending_replies'").all()
    ).toEqual([])
    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })

    // The old one-project-per-repo rule is gone, and the library still cascades.
    expect(
      service.createProject({
        clientOperationId: 'again',
        name: 'Shop again',
        prefix: 'AGAIN',
        repos: ['orca-shop']
      })
    ).toMatchObject({ ok: true })
    const link = (taskId: string, worktreeId: string, clientOperationId: string) =>
      work.linkWorkspace(
        {
          clientOperationId,
          taskId,
          hostId: 'local',
          kind: 'git-worktree',
          worktreeId,
          nameSnapshot: 'shop',
          linkedVia: 'manual'
        },
        'desktop'
      )
    expect(link('t2', SHOP_WORKTREE, 'link-taken')).toMatchObject({
      ok: false,
      code: 'workspace_already_linked'
    })
    expect(link('t2', 'repo::/work/shop-2', 'link-free')).toMatchObject({ ok: true })
    expect(service.removeProject({ clientOperationId: 'remove', projectId: 'p' })).toEqual({
      ok: true
    })
    expect(db.prepare('SELECT COUNT(*) AS count FROM local_task_statuses').get()).toEqual({
      count: 6
    })
    db.close()
  })

  it('reads a stored last host in this Orca’s own spelling, and any other host as none', () => {
    const db = LocalTasksDatabase.openTransient()
    const service = new LocalTasksService(db, () => 1_000_000)
    const created = service.createProject({ clientOperationId: 'p', name: 'Shop', prefix: 'SHOP' })
    const store = db.prepare('UPDATE local_task_projects SET last_execution_host_id = ?')
    const lastHost = () => service.listProjects().projects[0]?.lastExecutionHostId
    expect(created.ok).toBe(true)
    store.run('runtime:env-1')
    expect(lastHost()).toBeNull()
    store.run(' ssh:a/b ')
    expect(lastHost()).toBe('ssh:a%2Fb')
    db.close()
  })
})

const TREE = 'repo::/work/tree'

function identityOf(hostId: string, worktreeId: string): string {
  return workspaceIdentityKey({
    hostId,
    kind: 'git-worktree',
    instanceId: null,
    worktreeId,
    folderWorkspaceId: null
  })
}

/** Rows a v4 build stored as the client spelled the host, before writes respelled it. */
function hostSpelledV4Library() {
  const directory = mkdtempSync(join(tmpdir(), 'local-tasks-v4-'))
  directories.push(directory)
  const db = LocalTasksDatabase.open('profile', directory)
  const service = new LocalTasksService(db, () => 1_000)
  const project = service.createProject({ clientOperationId: 'p', name: 'Shop', prefix: 'SHOP' })
  if (!project.ok) {
    throw new Error(project.code)
  }
  const [a, b, c] = ['a', 'b', 'c'].map((title) => {
    const created = service.createTask(
      { clientOperationId: title, projectId: project.project.id, title },
      'desktop'
    )
    if (!created.ok) {
      throw new Error(created.code)
    }
    return created.task.id
  })
  const link = db.prepare(
    `INSERT INTO local_task_workspaces (task_id, host_id, kind, identity_key, worktree_id,
       linked_via, linked_at) VALUES (?, ?, 'git-worktree', ?, ?, 'manual', ?)`
  )
  link.run(a, 'ssh:a/b', identityOf('ssh:a/b', TREE), TREE, 1)
  link.run(b, 'ssh:a%2Fb', identityOf('ssh:a%2Fb', TREE), TREE, 2)
  link.run(c, ' local ', identityOf(' local ', SHOP_WORKTREE), SHOP_WORKTREE, 3)
  const session = db.prepare(
    `INSERT INTO local_task_sessions (id, task_id, host_id, worktree_id, surface, session_id,
       linked_via, opened_at) VALUES (?, ?, ?, ?, 'chat', ?, 'start', ?)`
  )
  session.run('sa', a, 'ssh:a/b', TREE, 'chat-a', 1)
  session.run('sb', b, 'ssh:a%2Fb', TREE, 'chat-b', 2)
  session.run('sc1', c, ' local ', SHOP_WORKTREE, 'chat-c', 3)
  session.run('sc2', c, 'local', SHOP_WORKTREE, 'chat-c', 4)
  const mark = db.prepare(
    'INSERT INTO local_task_attention_state (item_key, task_session_id, seen_at, created_at) VALUES (?, ?, 5, 5)'
  )
  for (const sessionId of ['sa', 'sb', 'sc2']) {
    mark.run(`${sessionId}@5`, sessionId)
  }
  db.close()
  stampVersion(directory, 4)
  return { directory, a, b, c }
}

function stampVersion(directory: string, version: number): void {
  const raw = new SyncDatabase(getLocalTasksDatabasePath('profile', directory))
  raw.pragma(`user_version = ${version}`)
  raw.close()
}

function linkRows(db: LocalTasksDatabase) {
  return {
    workspaces: db
      .prepare(
        'SELECT task_id, host_id, identity_key FROM local_task_workspaces ORDER BY linked_at'
      )
      .all(),
    sessions: db.prepare('SELECT id, host_id FROM local_task_sessions ORDER BY opened_at').all(),
    marks: db.prepare('SELECT item_key FROM local_task_attention_state ORDER BY item_key').all()
  }
}

describe('local tasks v5 host spellings', () => {
  it('respells a v4 library and keeps the earliest of two links that become one', () => {
    const { directory, a, b, c } = hostSpelledV4Library()
    const db = LocalTasksDatabase.open('profile', directory)
    const work = new LocalTasksService(db, () => 2_000).execution
    expect(db.prepare('PRAGMA user_version').get()).toEqual({
      user_version: LOCAL_TASKS_SCHEMA_VERSION
    })
    // The later link to the same workspace goes with its session and that session's mark.
    expect(linkRows(db)).toEqual({
      workspaces: [
        { task_id: a, host_id: 'ssh:a%2Fb', identity_key: identityOf('ssh:a%2Fb', TREE) },
        { task_id: c, host_id: 'local', identity_key: identityOf('local', SHOP_WORKTREE) }
      ],
      sessions: [
        { id: 'sa', host_id: 'ssh:a%2Fb' },
        { id: 'sc1', host_id: 'local' }
      ],
      marks: [{ item_key: 'sa@5' }]
    })
    for (const hostId of ['ssh:a/b', 'ssh:a%2Fb']) {
      expect(
        work.linkWorkspace(
          {
            clientOperationId: `again-${hostId}`,
            taskId: b,
            hostId,
            kind: 'git-worktree',
            worktreeId: TREE,
            linkedVia: 'manual'
          },
          'desktop'
        )
      ).toMatchObject({ ok: false, code: 'workspace_already_linked' })
    }
    expect(
      work.recordSession(
        {
          clientOperationId: 'old-link-session',
          taskId: a,
          hostId: 'ssh:a/b',
          surface: 'terminal',
          tabId: 'tab-new',
          linkedVia: 'manual'
        },
        'desktop'
      )
    ).toMatchObject({ ok: true, session: { hostId: 'ssh:a%2Fb', worktreeId: TREE } })
    db.close()
  })

  it('changes nothing when it runs again over a respelled library', () => {
    const { directory } = hostSpelledV4Library()
    const first = LocalTasksDatabase.open('profile', directory)
    const respelled = linkRows(first)
    first.close()
    stampVersion(directory, 4)
    const again = LocalTasksDatabase.open('profile', directory)
    expect(linkRows(again)).toEqual(respelled)
    again.close()
  })
})
