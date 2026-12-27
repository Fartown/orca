import { describe, expect, it } from 'vitest'
import { parseTraeModels } from './trae-commit-message-spec'

describe('parseTraeModels', () => {
  it('passes the listing name to -m, never the per-provider config_name alias', () => {
    const stdout = JSON.stringify([
      {
        name: 'model-a',
        config_name: 'provider-x/model-a',
        description: 'A',
        context_window: 1000
      },
      { name: 'model-a', config_name: 'provider-y/model-a' },
      { name: 'model-b', config_name: 'model-b-legacy' },
      { config_name: 'orphan-alias' }
    ])
    expect(parseTraeModels(stdout)).toEqual([
      { id: 'model-a', label: 'model-a', description: 'A', contextWindowTokens: 1000 },
      { id: 'model-b', label: 'model-b' }
    ])
  })
})
