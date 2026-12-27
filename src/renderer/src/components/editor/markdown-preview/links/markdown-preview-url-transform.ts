import { defaultUrlTransform } from 'react-markdown'
import { isWindowsAbsolutePathLike } from '../../../../../../shared/file-access/cross-platform-path'

export function markdownPreviewUrlTransform(value: string, key: string): string {
  if (
    (key === 'href' || key === 'src') &&
    (value.toLowerCase().startsWith('file:') || isWindowsAbsolutePathLike(value))
  ) {
    return value
  }
  if (key === 'src' && /^(?:attachment:|data:image\/)/i.test(value)) {
    return value
  }
  if (key === 'href' && /^tel:/i.test(value)) {
    return value
  }

  return defaultUrlTransform(value)
}
