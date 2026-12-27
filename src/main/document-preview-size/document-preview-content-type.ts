import { extname } from 'node:path'
import { FONT_FILE_MIME_TYPES } from '../../shared/file-preview/font-file-extensions'
import { IMAGE_AND_PDF_PREVIEW_MIME_TYPES } from '../../shared/file-preview/file-preview-kind'
import { MEDIA_FILE_MIME_TYPES } from '../../shared/file-preview/media-mime-types'

const DOC_PREVIEW_CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  ...IMAGE_AND_PDF_PREVIEW_MIME_TYPES,
  ...FONT_FILE_MIME_TYPES,
  ...MEDIA_FILE_MIME_TYPES
}

export function docPreviewContentType(relativePath: string): string {
  return (
    DOC_PREVIEW_CONTENT_TYPES[extname(relativePath).toLowerCase()] ?? 'application/octet-stream'
  )
}
