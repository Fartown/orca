// v9: one row per agent session the library's host may recommend a task for. No foreign keys on
// task_id or link_id: a decision outlives the task it named, and a dropped link is reconciled.
// v10: the row also carries what the session itself shows (title, turn notes), so it has a draft
// before any analysis; the rest of the v10 columns are for closed sessions (Fartown/orca#203).
export const LOCAL_TASK_RECOMMENDATION_V10_COLUMNS = [
  'title TEXT',
  'draft_source TEXT',
  'turn_notes_json TEXT',
  'orca_project_id TEXT',
  'branch TEXT',
  'cwd TEXT',
  'progress_text TEXT',
  'progress_at INTEGER',
  'summary_json TEXT',
  'ended_reason TEXT',
  // The agent's own session file; its host resolves the account home from it when resuming.
  'transcript_path TEXT'
] as const

export const LOCAL_TASK_RECOMMENDATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS local_task_session_recommendations (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  worktree_id TEXT NOT NULL,
  surface TEXT NOT NULL,
  pane_key TEXT,
  session_id TEXT,
  provider_session_id TEXT,
  agent TEXT,
  state TEXT NOT NULL,
  origin TEXT NOT NULL,
  turns INTEGER NOT NULL,
  auto_used INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  draft_json TEXT,
  edited_json TEXT NOT NULL,
  failure_json TEXT,
  source_json TEXT,
  task_id TEXT,
  link_id TEXT,
  suggestion_json TEXT,
  meta_json TEXT,
  closed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  ${LOCAL_TASK_RECOMMENDATION_V10_COLUMNS.join(',\n  ')}
);
CREATE UNIQUE INDEX IF NOT EXISTS local_task_session_recommendations_pane
  ON local_task_session_recommendations(host_id, pane_key)
  WHERE closed_at IS NULL AND pane_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS local_task_session_recommendations_session
  ON local_task_session_recommendations(host_id, session_id)
  WHERE closed_at IS NULL AND session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS local_task_session_recommendations_state
  ON local_task_session_recommendations(state, updated_at);
`
