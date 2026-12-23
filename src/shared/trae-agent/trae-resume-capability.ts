// Older hosts reject `trae` in ensureAgentSession's enum; clients offer TRAE resume only where this is published.
export const AGENT_SESSION_TRAE_RESUME_RUNTIME_CAPABILITY = 'agent-session.trae-resume.v1' as const
