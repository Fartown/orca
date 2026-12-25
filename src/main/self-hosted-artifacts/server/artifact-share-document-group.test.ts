import { mkdir, rename, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ArtifactShareDocuments } from '../../../shared/self-hosted-artifacts/artifact-share-documents-contract'
import { createArtifactShareOwnerService } from '../artifact-share-owner-service'
import { addArtifactShareComment } from '../store/artifact-share-comments'
import { readArtifactShareWorkspaces } from '../store/artifact-share-records'
import { ArtifactShareAppServer } from './artifact-share-app-server'
import {
  createArtifactShareSandbox,
  fetchLocal,
  findFreePort,
  usePreferredPort,
  type ArtifactShareSandbox
} from './artifact-share-test-fixtures'

let sandbox: ArtifactShareSandbox
let server: ArtifactShareAppServer
let port: number
let token: string

const write = async (path: string): Promise<void> => {
  await mkdir(dirname(join(sandbox.workspace, path)), { recursive: true })
  await writeFile(join(sandbox.workspace, path), `# ${path}\n`)
}

const LETTER = [
  'docs/issue/letters/journal.md',
  'docs/issue/letters/requirements/letters.md',
  'docs/issue/letters/tests/cases/reading.md'
]

beforeEach(async () => {
  sandbox = await createArtifactShareSandbox()
  const others = Array.from({ length: 31 }, (_, index) => `docs/issue/other-${index}/journal.md`)
  await Promise.all(
    [
      'README.md',
      'docs/issue/README.md',
      'docs/issue/letters/.drafts/secret.md',
      ...others,
      ...LETTER
    ].map(write)
  )
  port = await findFreePort()
  await usePreferredPort(sandbox.home, port)
  server = new ArtifactShareAppServer({
    home: sandbox.home,
    computerLabel: 'test-computer',
    viewer: null,
    listIpCandidates: async () => ['10.0.0.5']
  })
  await server.setEnabled(true)
  const owner = createArtifactShareOwnerService({
    home: sandbox.home,
    host: { executionHostId: 'local', label: 'test-computer' },
    readStatus: () => server.status()
  })
  const shared = await owner.share({
    workspaceRoot: sandbox.workspace,
    sourcePath: join(sandbox.workspace, LETTER[0])
  })
  token = shared.file.workspace?.token ?? ''
})

afterEach(async () => {
  await server.stop()
  await sandbox.cleanup()
})

const documentsOf = async (path: string): Promise<ArtifactShareDocuments> => {
  const response = await fetchLocal(port, `/_share/documents/${token}/${path}`)
  expect(response.status).toBe(200)
  return ArtifactShareDocuments.parse(JSON.parse(response.body))
}

it('names the group of a document and nothing hidden, linked or outside of it', async () => {
  await symlink(
    join(sandbox.workspace, 'README.md'),
    join(sandbox.workspace, 'docs/issue/letters/linked.md')
  )
  const [workspace] = readArtifactShareWorkspaces(sandbox.home)
  await addArtifactShareComment(
    sandbox.home,
    { rootPath: workspace.rootPath, relativePath: LETTER[2] },
    { body: 'Why?', startLine: 1, endLine: 1 },
    new Date('2026-12-25T08:00:00.000Z')
  )
  const { folder, documents } = await documentsOf(LETTER[1])
  expect(folder).toBe('docs/issue/letters')
  expect(documents.map(({ relativePath, openComments }) => [relativePath, openComments])).toEqual([
    [LETTER[0], 0],
    [LETTER[1], 0],
    [LETTER[2], 1]
  ])
})

it('names only what is beside a document whose folder holds several groups', async () => {
  const { documents } = await documentsOf('README.md')
  expect(documents.map(({ relativePath }) => relativePath)).toEqual(['README.md'])
})

it('answers nothing for what the link does not open', async () => {
  for (const path of [
    `${token}/docs/issue/letters/.drafts/secret.md`,
    `${token}/docs/issue/letters`,
    `${token}/docs/missing.md`,
    `${token}/.env`,
    `AAAAAAAAAAAAAAAAAAAAAA/${LETTER[0]}`
  ]) {
    expect((await fetchLocal(port, `/_share/documents/${path}`)).status).toBe(404)
  }
})

it('names nothing once the shared folder is a link to another one', async () => {
  await documentsOf(LETTER[0])
  await rename(sandbox.workspace, `${sandbox.workspace}-moved`)
  await symlink(`${sandbox.workspace}-moved`, sandbox.workspace, 'junction')
  const response = await fetchLocal(port, `/_share/documents/${token}/${LETTER[0]}`)
  expect(response.status).toBe(404)
})
