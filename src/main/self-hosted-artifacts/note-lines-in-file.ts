import { open } from 'node:fs/promises'
import type { NoteLines, NotePlace } from '../../shared/markdown-reader/note-place'

/** A longer text is not searched: it would hold up everything else this process does. */
const LARGEST = 1024 * 1024

/** On which lines of the file each comment is now; undefined when the file cannot be read. */
export async function noteLinesInFile(
  path: string,
  places: readonly NotePlace[]
): Promise<NoteLines[] | undefined> {
  try {
    const file = await open(path, 'r')
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size > LARGEST) {
        return undefined
      }
      const { noteLinesIn } = await import('../../shared/markdown-reader/note-lines')
      const linesOf = noteLinesIn(await file.readFile('utf8'))
      return places.map((place) => linesOf(place))
    } finally {
      await file.close()
    }
  } catch {
    return undefined
  }
}
