import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_DIRECTORIES = 200
const MAX_TITLES = 20
const HEAD_BYTES = 2048

async function readHead(path: string): Promise<string | null> {
  try {
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(HEAD_BYTES)
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0)
      return buffer.subarray(0, bytesRead).toString('utf8')
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

function frontMatterValue(head: string, key: string): string | null {
  const match = new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(head)
  return match ? match[1].trim().replace(/^['"]|['"]$/g, '') : null
}

/**
 * Requirement titles a repository keeps in the task-leader layout (`docs/issue/<name>/journal.md`),
 * newest update first. Only each journal's front matter is read; a repository without the layout
 * has none.
 */
export async function readLocalTaskRequirementTitles(workspacePath: string): Promise<string[]> {
  const root = join(workspacePath, 'docs', 'issue')
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const found: { title: string; updated: string }[] = []
  for (const entry of entries.slice(0, MAX_DIRECTORIES)) {
    if (!entry.isDirectory()) {
      continue
    }
    const head = await readHead(join(root, entry.name, 'journal.md'))
    if (head === null) {
      continue
    }
    const title = frontMatterValue(head, 'title') ?? entry.name
    const status = frontMatterValue(head, 'status')
    found.push({
      title: status ? `${title} (${status})` : title,
      updated: frontMatterValue(head, 'updated') ?? ''
    })
  }
  return found
    .toSorted((a, b) => b.updated.localeCompare(a.updated))
    .slice(0, MAX_TITLES)
    .map((requirement) => requirement.title)
}
