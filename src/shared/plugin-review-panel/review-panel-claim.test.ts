import { describe, expect, it } from 'vitest'
import { parseReviewPanelClaim } from './review-panel-claim'

describe('parseReviewPanelClaim', () => {
  it('accepts only an answer naming a well-formed panel id', () => {
    expect(parseReviewPanelClaim({ panelId: 'codebase-mr' })).toEqual({ panelId: 'codebase-mr' })
    expect(parseReviewPanelClaim('{"panelId":"mr"}')).toEqual({ panelId: 'mr' })
    for (const refused of [
      null,
      undefined,
      'not json',
      'null',
      {},
      { panelId: 7 },
      { panelId: '../other.plugin/panel' },
      { panelId: 'a/b' }
    ]) {
      expect(parseReviewPanelClaim(refused)).toBeNull()
    }
  })
})
