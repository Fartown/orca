import {
  ARTIFACT_SHARE_COMMENTS_SEGMENT,
  ARTIFACT_SHARE_HTML_COMMENTS_SEGMENT,
  ArtifactShareCommentList,
  ArtifactShareCommentSaved,
  type ArtifactShareComment,
  type ArtifactShareCommentInput,
  type ArtifactShareThreadChange
} from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'

export type ShareCommentPostError =
  | 'rate-limited'
  | 'too-many-comments'
  | 'failed'
  | 'conflict'
  | 'document-changed'

function commentsUrl(html: boolean): string {
  const segment = html ? ARTIFACT_SHARE_HTML_COMMENTS_SEGMENT : ARTIFACT_SHARE_COMMENTS_SEGMENT
  return `/_share/${segment}${window.location.pathname}`
}

const NOT_FOUND = 404

/** Null when this server cannot take comments (an older Orca, or the file is no longer shared). */
export async function fetchShareComments(
  html = false
): Promise<ArtifactShareComment[] | null | 'failed'> {
  try {
    const response = await fetch(commentsUrl(html), {
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    })
    if (!response.ok) {
      return response.status === NOT_FOUND ? null : 'failed'
    }
    const parsed = ArtifactShareCommentList.safeParse(await response.json())
    return parsed.success ? parsed.data.comments : null
  } catch {
    return 'failed'
  }
}

export async function postShareComment(
  input: ArtifactShareCommentInput,
  html: boolean,
  operation: string,
  sourceVersion?: string
): Promise<{ comment: ArtifactShareComment } | { failure: ShareCommentPostError }> {
  try {
    const response = await fetch(commentsUrl(html), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Orca-Operation': operation,
        ...(sourceVersion ? { 'X-Orca-Source': sourceVersion } : {})
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify(input)
    })
    if (response.status === 429) {
      return { failure: 'rate-limited' }
    }
    if (response.status === 409) {
      const reason: unknown = (await response.json()).error
      if (reason === 'document-changed') {
        return { failure: 'document-changed' }
      }
      if (reason !== 'too-many-comments') {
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

type CommentPosition = Pick<ArtifactShareCommentInput, 'quote' | 'anchorContext'> & {
  range: Pick<ArtifactShareCommentInput, 'startLine' | 'endLine'>
}

function commentRequest(
  method: 'PATCH' | 'DELETE',
  html: boolean,
  id: string,
  version: string,
  body?: string,
  position?: CommentPosition,
  sourceVersion?: string
): Promise<Response> {
  return fetch(`${commentsUrl(html)}?id=${encodeURIComponent(id)}`, {
    method,
    signal: AbortSignal.timeout(15_000),
    headers: {
      Accept: 'application/json',
      'X-Orca-Version': version,
      ...(position && sourceVersion ? { 'X-Orca-Source': sourceVersion } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined
      ? {}
      : {
          body: JSON.stringify({
            body,
            position:
              html && position
                ? { quote: position.quote, anchorContext: position.anchorContext }
                : position
          })
        })
  })
}

/** Null when it was not saved; nothing in it when what it changes is gone. */
export async function changeShareThread(
  ids: readonly string[],
  thread: ArtifactShareThreadChange
): Promise<ArtifactShareComment[] | null> {
  try {
    const query = ids.map((id) => `id=${encodeURIComponent(id)}`).join('&')
    const response = await fetch(`${commentsUrl(false)}?${query}`, {
      method: 'PATCH',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        // An answer goes with whatever the comment says now.
        'X-Orca-Version': 'any'
      },
      body: JSON.stringify({ thread })
    })
    if (response.status === 404) {
      return []
    }
    const parsed = response.ok ? ArtifactShareCommentList.safeParse(await response.json()) : null
    return parsed?.success ? parsed.data.comments : null
  } catch {
    return null
  }
}

export async function editShareComment(
  html: boolean,
  id: string,
  body: string,
  version: string,
  position?: CommentPosition,
  sourceVersion?: string
): Promise<ArtifactShareComment | 'conflict' | 'document-changed' | null> {
  try {
    const response = await commentRequest('PATCH', html, id, version, body, position, sourceVersion)
    if (response.status === 409 && (await response.json()).error === 'document-changed') {
      return 'document-changed'
    }
    if (response.status === 409 || response.status === 404) {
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
  html: boolean,
  id: string,
  version: string
): Promise<'deleted' | 'gone' | 'failed' | 'conflict'> {
  try {
    const response = await commentRequest('DELETE', html, id, version)
    if (response.status === 409) {
      return 'conflict'
    }
    return response.ok ? 'deleted' : response.status === 404 ? 'gone' : 'failed'
  } catch {
    return 'failed'
  }
}
