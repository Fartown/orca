import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { inCredentialFileOrder, stageCredentialFile } from '../credentials/credential-file-io'

const revisionFile = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    grants: z.array(
      z
        .strictObject({
          binding: z.string().min(1),
          highestRevision: z.int().positive(),
          revokedThrough: z.int().nonnegative(),
          pendingRevokedThrough: z.int().positive().optional()
        })
        .refine(
          ({ highestRevision, revokedThrough, pendingRevokedThrough }) =>
            highestRevision >= revokedThrough &&
            (pendingRevokedThrough === undefined || pendingRevokedThrough <= revokedThrough)
        )
    )
  })
)

export type ProjectSessionRevision = z.infer<typeof revisionFile>['grants'][number]
type SaveRevisions = (assertCurrent: () => void) => Promise<void>

export function inProjectSessionRevisionOrder<T>(
  profileDirectory: string,
  run: (revisions: Map<string, ProjectSessionRevision>, save: SaveRevisions) => Promise<T> | T
): Promise<T> {
  const path = join(profileDirectory, 'cross-host-session-revocations.json')
  return inCredentialFileOrder(path, async () => {
    const revisions = await readProjectSessionRevisions(path)
    return run(revisions, async (assertCurrent) => {
      await stageCredentialFile(
        path,
        JSON.stringify({ version: 1, grants: [...revisions.values()] }),
        {
          createDirectory: true,
          syncFile: true,
          requirePrivateWindowsFile: true,
          shouldPublish: () => {
            assertCurrent()
            return true
          }
        }
      )
    })
  })
}

async function readProjectSessionRevisions(
  path: string
): Promise<Map<string, ProjectSessionRevision>> {
  try {
    const { grants } = revisionFile.parse(JSON.parse(await readFile(path, 'utf8')))
    const byPairing = new Map(grants.map((grant) => [grant.binding, grant]))
    if (byPairing.size !== grants.length) {
      throw new Error('Duplicate pairing in the project session revocation file.')
    }
    return byPairing
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return new Map()
    }
    throw error
  }
}
