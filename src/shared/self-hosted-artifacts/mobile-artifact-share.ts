import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { ARTIFACT_SHARE_TOKEN_PATTERN } from './artifact-share-contract'

export const MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN = /\.(?:html?|md|markdown)$/i

export const MobileArtifactShareRequest = lazyZodSchema(() => {
  const worktree = z.string().startsWith('id:').min(4).max(32_768)
  const path = z.string().min(1).max(32_768)
  const document = path.regex(MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN)
  const file = z.strictObject({ worktree, relativePath: document })
  const markdownTab = z.strictObject({
    worktree,
    markdownTabId: z.string().min(1).max(32_768),
    expectedFilePath: path.regex(/\.(?:md|markdown)$/i)
  })
  const granted = z.strictObject({
    worktree,
    absolutePath: document,
    grantId: z.string().min(1).max(256)
  })
  const attachment = z.strictObject({ worktree, chatAttachmentPath: document })
  const lookup = { action: z.literal('lookup') }
  const share = { action: z.literal('share'), rootPath: path }
  const stop = { action: z.literal('stop'), token: z.string().regex(ARTIFACT_SHARE_TOKEN_PATTERN) }
  return z.union([
    file.extend(lookup),
    markdownTab.extend(lookup),
    granted.extend(lookup),
    attachment.extend(lookup),
    file.extend(share),
    markdownTab.extend(share),
    granted.extend(share),
    attachment.extend(share),
    file.extend(stop),
    markdownTab.extend(stop),
    granted.extend(stop),
    attachment.extend(stop)
  ])
})
export type MobileArtifactShareRequest = z.infer<typeof MobileArtifactShareRequest>

export const MobileArtifactShareFailureDetails = lazyZodSchema(() =>
  z.object({
    port: z.number().int().min(1).max(65535).optional(),
    reason: z.string().optional()
  })
)

export const MobileArtifactShareResult = lazyZodSchema(() =>
  z.object({
    ...MobileArtifactShareFailureDetails.shape,
    hostLabel: z.string(),
    service: z.enum([
      'serving',
      'sharing-off',
      'orca-not-running',
      'port-conflict',
      'failed',
      'unverifiable'
    ]),
    rootPath: z.string().min(1),
    workspaceLabel: z.string().min(1),
    token: z.string().regex(ARTIFACT_SHARE_TOKEN_PATTERN).nullable(),
    url: z.url({ protocol: /^https?$/ }).nullable()
  })
)
export type MobileArtifactShareResult = z.infer<typeof MobileArtifactShareResult>
