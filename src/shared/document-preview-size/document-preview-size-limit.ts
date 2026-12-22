export const DOCUMENT_PREVIEW_TEXT_MAX_BYTES = 20 * 1024 * 1024

/** A reader with no transport budget, or one asking for a scoped chunk, gets the document cap. */
export function documentPreviewTextCap(
  maxContentBytes: number | undefined,
  chunk: unknown,
  transportCapBytes: number
): number {
  return maxContentBytes === undefined || chunk !== undefined
    ? DOCUMENT_PREVIEW_TEXT_MAX_BYTES
    : transportCapBytes
}
