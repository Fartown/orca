import { describe, expect, it } from 'vitest'
import { createFakeSpawnedChild } from '../../shared/__fixtures__/fake-spawned-child'
import { planCommitMessageGeneration } from '../../shared/source-control/ai/generation/commit-message-plan'
import { generationArgumentText } from '../../shared/source-control/ai/generation/generation-argument'
import { prepareSourceControlReadOnlyPlan } from '../text-generation/policies/source-control-read-only-policy'
import type { SpawnSourceControlAgent } from '../text-generation/source-control-text-generation-types'

describe('TRAE commit message generation runs read-only like Codex', () => {
  it('turns off every configured MCP server, plugins and apps before traecli exec', async () => {
    const planned = planCommitMessageGeneration({ agentId: 'trae', model: 'model-a' }, 'summarize')
    expect(planned.ok).toBe(true)
    if (!planned.ok) {
      return
    }
    const probes: { binary: string; args: string[] }[] = []
    const spawnAgent: SpawnSourceControlAgent = (input) => {
      probes.push({ binary: input.binary, args: input.args })
      const child = createFakeSpawnedChild()
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from('[{"name":"demo"},{"name":"docs"}]'))
        child.emit('close', 0)
      })
      return child
    }

    const prepared = await prepareSourceControlReadOnlyPlan({
      agentId: 'trae',
      plan: planned.plan,
      target: { kind: 'local', cwd: process.cwd() },
      signal: new AbortController().signal,
      spawnAgent
    }).result

    expect(probes).toHaveLength(1)
    expect(probes[0].binary).toBe(planned.plan.binary)
    expect(probes[0].args.slice(-3)).toEqual(['mcp', 'list', '--json'])
    expect(prepared.args.slice(planned.plan.args.length).map(generationArgumentText)).toEqual([
      '-c',
      'features.plugins=false',
      '-c',
      'features.apps=false',
      '-c',
      'mcp_servers={"demo"={enabled=false},"docs"={enabled=false}}'
    ])
  })
})
