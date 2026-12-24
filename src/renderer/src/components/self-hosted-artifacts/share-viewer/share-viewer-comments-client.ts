import {
  ARTIFACT_SHARE_COMMENTS_SEGMENT,
  ARTIFACT_SHARE_HTML_COMMENTS_SEGMENT,
  ArtifactShareCommentList,
  ArtifactShareCommentSaved,
  type ArtifactShareComment,
  type ArtifactShareCommentInput
} from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'

export type ShareCommentPostError = 'rate-limited' | 'too-many-comments' | 'failed' | 'conflict'

function commentsUrl(html: boolean): string {
  const segment = html ? ARTIFACT_SHARE_HTML_COMMENTS_SEGMENT : ARTIFACT_SHARE_COMMENTS_SEGMENT
  return `/_share/${segment}${window.location.pathname}`
}

/** Null when this server cannot take comments (an older Orca, or the file is no longer shared). */
export async function fetchShareComments(html = false): Promise<ArtifactShareComment[] | null> {
  try {
    const response = await fetch(commentsUrl(html), {
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    })
    if (!response.ok) {
      return null
    }
    const parsed = ArtifactShareCommentList.safeParse(await response.json())
    return parsed.success ? parsed.data.comments : null
  } catch {
    return null
  }
}

export async function postShareComment(
  input: ArtifactShareCommentInput,
  operation?: string
): Promise<{ comment: ArtifactShareComment } | { failure: ShareCommentPostError }> {
  try {
    const response = await fetch(commentsUrl(operation !== undefined), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(operation ? { 'X-Orca-Operation': operation } : {})
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify(input)
    })
    if (response.status === 429) {
      return { failure: 'rate-limited' }
    }
    if (response.status === 409) {
      if (operation && (await response.json()).error !== 'too-many-comments') {
        return { failure: 'conflict' }
      }
      return { failure: 'too-many-comments' }
    }
    if (!response.ok) {
      return { failure: 'failed' }
    }
    const parsed = ArtifactShareCommentSaved.safeParse(await response.json())
    return parsed.success ? parsed.data : { failure: 'failed' }
  } catch {
    return { failure: 'failed' }
  }
}

function commentRequest(
  method: 'PATCH' | 'DELETE',
  id: string,
  version?: string,
  body?: string,
  position?: Pick<ArtifactShareCommentInput, 'quote' | 'anchorContext'>
): Promise<Response> {
  return fetch(`${commentsUrl(version !== undefined)}?id=${encodeURIComponent(id)}`, {
    method,
    signal: AbortSignal.timeout(15_000),
    headers: {
      Accept: 'application/json',
      ...(version ? { 'X-Orca-Version': version } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify({ body, position }) })
  })
}

export async function editShareComment(
  id: string,
  body: string,
  version?: string,
  position?: Pick<ArtifactShareCommentInput, 'quote' | 'anchorContext'>
): Promise<ArtifactShareComment | 'conflict' | null> {
  try {
    const response = await commentRequest('PATCH', id, version, body, position)
    if (version && (response.status === 409 || response.status === 404)) {
      return 'conflict'
    }
    if (!response.ok) {
      return null
    }
    const parsed = ArtifactShareCommentSaved.safeParse(await response.json())
    return parsed.success ? parsed.data.comment : null
  } catch {
    return null
  }
}

/** 'gone' when someone else already removed it, which the reader sees the same as deleted. */
export async function deleteShareComment(
  id: string,
  version?: string
): Promise<'deleted' | 'gone' | 'failed' | 'conflict'> {
  try {
    const response = await commentRequest('DELETE', id, version)
    if (version && response.status === 409) {
      return 'conflict'
    }
    return response.ok ? 'deleted' : response.status === 404 ? 'gone' : 'failed'
  } catch {
    return 'failed'
  }
}
