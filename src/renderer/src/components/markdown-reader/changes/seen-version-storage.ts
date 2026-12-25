/** A document as it was read last. Its blocks are kept whole, or as digests when it is very long. */
export type SeenVersion = {
  key: string
  readAt: number
  modifiedAt: number | null
  isWhole: boolean
  blocks: string[]
}
export type SeenMark = Pick<SeenVersion, 'key' | 'readAt' | 'modifiedAt'>

const DATABASE = 'orca-markdown-reader'
const VERSIONS = 'versions'
/** Apart from the texts, so that a list of documents does not load them. */
const MARKS = 'marks'
const KEPT = 200

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

let opened: Promise<IDBDatabase> | undefined

function database(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(VERSIONS, { keyPath: 'key' })
      request.result.createObjectStore(MARKS, { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      opened = undefined
      reject(request.error)
    }
  })
  return opened
}

export async function readSeenVersion(key: string): Promise<SeenVersion | null> {
  const store = (await database()).transaction(VERSIONS).objectStore(VERSIONS)
  return ((await settled(store.get(key))) as SeenVersion | undefined) ?? null
}

export async function readSeenMarks(): Promise<SeenMark[]> {
  const store = (await database()).transaction(MARKS).objectStore(MARKS)
  return (await settled(store.getAll())) as SeenMark[]
}

export async function writeSeenVersion(version: SeenVersion): Promise<void> {
  const { key, readAt, modifiedAt } = version
  const transaction = (await database()).transaction([VERSIONS, MARKS], 'readwrite')
  const versions = transaction.objectStore(VERSIONS)
  const marks = transaction.objectStore(MARKS)
  versions.put(version)
  marks.put({ key, readAt, modifiedAt } satisfies SeenMark)
  const all = (await settled(marks.getAll())) as SeenMark[]
  for (const { key: old } of all.toSorted((a, b) => b.readAt - a.readAt).slice(KEPT)) {
    versions.delete(old)
    marks.delete(old)
  }
}
