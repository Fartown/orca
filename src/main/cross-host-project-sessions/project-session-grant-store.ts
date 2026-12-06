import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { inCredentialFileOrder, stageCredentialFile } from '../credentials/credential-file-io'

const BINDING_SCHEMA = lazyZodSchema(() =>
  z.object({
    serverFingerprint: z.string().min(1),
    pairingFingerprint: z.string().min(1),
    pairingRevision: z.int().nonnegative()
  })
)

const GRANT_SCHEMA = lazyZodSchema(() =>
  z.object({
    revision: z.int().positive(),
    enabled: z.boolean(),
    pendingRevokeRevision: z.int().positive().nullable()
  })
)

const STORED_GRANT_SCHEMA = lazyZodSchema(() =>
  BINDING_SCHEMA.extend(GRANT_SCHEMA.shape).refine(
    ({ revision, enabled, pendingRevokeRevision }) =>
      pendingRevokeRevision === null ||
      pendingRevokeRevision < revision ||
      (pendingRevokeRevision === revision && !enabled)
  )
)

const GRANT_FILE_SCHEMA = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    grants: z.array(STORED_GRANT_SCHEMA)
  })
)

export type ProjectSessionGrantBinding = z.infer<typeof BINDING_SCHEMA>

export type ProjectSessionGrant = z.infer<typeof GRANT_SCHEMA>

type StoredGrant = z.infer<typeof STORED_GRANT_SCHEMA>

const DEFAULT_GRANT: ProjectSessionGrant = {
  revision: 0,
  enabled: false,
  pendingRevokeRevision: null
}

const grantFileGenerations = new Map<string, number>()

function samePairing(current: StoredGrant, binding: ProjectSessionGrantBinding): boolean {
  return (
    current.pairingFingerprint === binding.pairingFingerprint &&
    current.pairingRevision === binding.pairingRevision
  )
}

function publicGrant({
  revision,
  enabled,
  pendingRevokeRevision
}: ProjectSessionGrant = DEFAULT_GRANT): ProjectSessionGrant {
  return { revision, enabled, pendingRevokeRevision }
}

export class ProjectSessionGrantStore {
  private readonly path: string

  constructor(userDataPath: string) {
    this.path = join(userDataPath, 'cross-host-session-grants.json')
  }

  get(binding: ProjectSessionGrantBinding): Promise<ProjectSessionGrant> {
    return this.withCurrent(binding, (grant) => grant)
  }

  getMany(bindings: readonly ProjectSessionGrantBinding[]): Promise<ProjectSessionGrant[]> {
    return inCredentialFileOrder(this.path, async () => {
      const entries = await this.read()
      return bindings.map((binding) => {
        const current = entries.get(binding.serverFingerprint)
        return publicGrant(current && samePairing(current, binding) ? current : undefined)
      })
    })
  }

  observe(binding: ProjectSessionGrantBinding): Promise<{
    grant: ProjectSessionGrant
    isCurrent: () => boolean
  }> {
    return this.withCurrent(binding, (grant) => {
      const generation = grantFileGenerations.get(this.path)
      return { grant, isCurrent: () => generation === grantFileGenerations.get(this.path) }
    })
  }

  withCurrent<T>(
    binding: ProjectSessionGrantBinding,
    commit: (grant: ProjectSessionGrant) => T
  ): Promise<T> {
    return inCredentialFileOrder(this.path, async () => {
      const current = (await this.read()).get(binding.serverFingerprint)
      return commit(publicGrant(current && samePairing(current, binding) ? current : undefined))
    })
  }

  /** Bind a pairing already verified by the local server registry. */
  bind(binding: ProjectSessionGrantBinding): Promise<ProjectSessionGrant> {
    return this.change(binding)
  }

  setEnabled(
    binding: ProjectSessionGrantBinding,
    enabled: boolean,
    assertCurrent?: () => void
  ): Promise<ProjectSessionGrant> {
    return this.change(binding, enabled, assertCurrent)
  }

  confirmRevocation(binding: ProjectSessionGrantBinding, revision: number): Promise<boolean> {
    return inCredentialFileOrder(this.path, async () => {
      const grants = await this.read()
      const current = grants.get(binding.serverFingerprint)
      if (
        !current ||
        !samePairing(current, binding) ||
        current.pendingRevokeRevision !== revision
      ) {
        return false
      }
      grants.set(binding.serverFingerprint, { ...current, pendingRevokeRevision: null })
      await this.write(grants)
      return true
    })
  }

  private change(
    binding: ProjectSessionGrantBinding,
    requested?: boolean,
    assertCurrent?: () => void
  ): Promise<ProjectSessionGrant> {
    return inCredentialFileOrder(this.path, async () => {
      const verifiedBinding = BINDING_SCHEMA.parse(binding)
      const grants = await this.read()
      const current = grants.get(verifiedBinding.serverFingerprint)
      const enabled = requested ?? current?.enabled ?? false
      if (!current && !enabled) {
        assertCurrent?.()
        return publicGrant()
      }
      if (current) {
        const same = samePairing(current, verifiedBinding)
        if (same && current.enabled === enabled) {
          assertCurrent?.()
          return publicGrant(current)
        }
        if (!same && verifiedBinding.pairingRevision <= current.pairingRevision) {
          throw new Error('The server pairing changed before updating the project session grant.')
        }
      }

      const revision = (current?.revision ?? 0) + 1
      let pendingRevokeRevision: number | null = null
      // A replacement credential cannot acknowledge its predecessor's revocation.
      if (current && current.pairingFingerprint === verifiedBinding.pairingFingerprint) {
        pendingRevokeRevision =
          current.enabled && !enabled ? revision : current.pendingRevokeRevision
      }
      const next = STORED_GRANT_SCHEMA.parse({
        ...verifiedBinding,
        revision,
        enabled,
        pendingRevokeRevision
      })
      assertCurrent?.()
      grants.set(next.serverFingerprint, next)
      await this.write(grants, assertCurrent)
      return publicGrant(next)
    })
  }

  private async read(): Promise<Map<string, StoredGrant>> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return new Map()
      }
      throw error
    }

    const { grants } = GRANT_FILE_SCHEMA.parse(JSON.parse(text))
    const byServer = new Map(grants.map((grant) => [grant.serverFingerprint, grant]))
    if (byServer.size !== grants.length) {
      throw new Error('Duplicate server in the project session grant file.')
    }
    return byServer
  }

  private async write(grants: ReadonlyMap<string, StoredGrant>, assertCurrent?: () => void) {
    const text = JSON.stringify({ version: 1, grants: [...grants.values()] }, null, 2)
    await stageCredentialFile(this.path, text, {
      createDirectory: true,
      syncFile: true,
      requirePrivateWindowsFile: true,
      shouldPublish: () => {
        assertCurrent?.()
        grantFileGenerations.set(this.path, (grantFileGenerations.get(this.path) ?? 0) + 1)
        return true
      }
    })
  }
}
