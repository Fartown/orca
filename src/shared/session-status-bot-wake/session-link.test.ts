import { describe, expect, it } from 'vitest'
import { parseSessionLink, sessionLinkMarkdown } from './session-link'

const ID = '3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10'

describe('session link', () => {
  it('round-trips a session through the link a notice prints, and names nothing else', () => {
    expect(
      sessionLinkMarkdown({
        sessionName: 'fix [x] \\ tests',
        orcaSessionId: ID,
        environmentId: null
      })
    ).toBe(`[fix (x) \\\\ tests](orca_session_id:${ID})`)
    expect(parseSessionLink(`orca_session_id:${ID}`)).toEqual({
      address: `orca_session_id:${ID}`,
      environment: null
    })
    expect(parseSessionLink(`orca_session_id:${ID}@env-1`)).toEqual({
      address: `orca_session_id:${ID}`,
      environment: 'env-1'
    })
    for (const target of [
      `https://example.com/orca_session_id:${ID}`,
      'orca_session_id:abc) rm',
      'orca_session_id:',
      `orca_session_id:${ID}@a@b`,
      `orca_session_id:${ID}@env 1`,
      `orca_session_id:${ID}@`,
      'item:3'
    ]) {
      expect(parseSessionLink(target)).toBeNull()
    }
    expect(
      sessionLinkMarkdown({ sessionName: 's', orcaSessionId: ID, environmentId: 'env; curl evil' })
    ).toBeNull()
    expect(
      sessionLinkMarkdown({ sessionName: 's', orcaSessionId: 'abc) rm', environmentId: null })
    ).toBeNull()
  })
})
