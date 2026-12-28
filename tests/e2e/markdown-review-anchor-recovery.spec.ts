import { runProcessSync } from '@orca/process-host'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, type Page, type TestInfo } from '@stablyai/playwright-test'
import { test } from './desktop/electron-fixtures/orca-app'
import {
  getActiveWorktreeContext,
  openMarkdownFixture
} from './fork-fixtures/editor/markdown/markdown-editor-fixture'
import { launchHeadlessPairedRuntimeHost } from './fork-fixtures/remote/paired-runtime/client-hosts/headless-paired-runtime-host'
import { launchPairedElectronClient } from './remote/paired-runtime/client-hosts/paired-electron-client'
import { waitForPairedClientWorktree } from './fork-fixtures/remote/paired-runtime/client-hosts/paired-client-host-session'
import { reserveLocalPort } from './fork-fixtures/remote/managed-ssh/host-lifecycle/reserve-local-port'
import {
  decodePairingOffer,
  encodePairingOffer
} from '../../src/shared/remote-runtime/pairing/pairing'
import type { Repo } from '../../src/shared/repository/repo-types'
import type { Worktree } from '../../src/shared/worktree/types'

const SOURCE = '# Heading\n\nRemaining text\n\nMoved text\n'

async function seedNotes(page: Page, worktreeId: string) {
  return page.evaluate(async (worktreeId) => {
    const add = window.__store!.getState().addDiffComment
    // The seeded repo is a local worktree, served by this app on its own machine.
    const owner = {
      kind: 'worktree' as const,
      worktreeId,
      authority: { endpoint: { kind: 'self' as const }, at: 'local' as const }
    }
    const base = {
      worktreeId,
      filePath: 'anchor-review.md',
      source: 'markdown' as const,
      side: 'modified' as const
    }
    const missing = await add(owner, {
      ...base,
      lineNumber: 2,
      selectedText: 'Removed text',
      body: 'Original review body'
    })
    const moved = await add(owner, {
      ...base,
      lineNumber: 999,
      selectedText: 'Moved text',
      body: 'Moved review body'
    })
    const normal = await add(owner, {
      ...base,
      lineNumber: 3,
      selectedText: 'Remaining text',
      body: 'Unchanged review body'
    })
    if (!missing || !moved || !normal) {
      throw new Error('Failed to persist fixture notes')
    }
    return { missing, moved, normal }
  }, worktreeId)
}

const noteCard = (page: Page, id: string) => page.locator(`[data-markdown-reader-note="${id}"]`)

const noteList = (page: Page) => page.getByRole('complementary', { name: /^(Comments|评论)$/ })

const noteGroup = (page: Page, name: RegExp) => noteList(page).getByRole('radio', { name })

const OPEN = /^(Open|待处理)/
const OUTDATED = /^(Outdated|已过期)/

async function chooseFromMenu(page: Page, id: string, item: RegExp) {
  await noteCard(page, id).click()
  await noteCard(page, id)
    .getByRole('button', { name: /^(More for this comment|这条评论的更多操作)$/ })
    .click()
  await page.getByRole('menuitem', { name: item }).click()
}

async function exerciseNotes(
  page: Page,
  notes: Awaited<ReturnType<typeof seedNotes>>,
  testInfo: TestInfo
) {
  const list = noteList(page)
  // Beside the text, or in the header of a narrow pane.
  const toggle = page.getByRole('button', { name: /^((Open|Close) Comments|(打开|收起)评论)/ })
  await expect(toggle).toBeAttached()
  if (!(await list.isVisible())) {
    await toggle.click()
  }
  await expect(noteGroup(page, OPEN)).toContainText('2')
  await expect(noteGroup(page, OUTDATED)).toContainText('1')
  await noteGroup(page, OPEN).click()
  await expect(noteCard(page, notes.moved.id)).toContainText('Moved review body')
  await expect(noteCard(page, notes.normal.id)).toBeVisible()
  await expect(list).not.toContainText(/Original text not found|未找到原文/)
  await noteGroup(page, OUTDATED).click()
  await expect(noteCard(page, notes.missing.id)).toContainText(/Original text not found|未找到原文/)
  await page.screenshot({
    path: testInfo.outputPath('recovered-review-notes.png'),
    animations: 'disabled'
  })
  await chooseFromMenu(page, notes.missing.id, /^(Edit|编辑)$/)
  await noteCard(page, notes.missing.id).locator('textarea').fill('Edited unresolved review')
  await noteCard(page, notes.missing.id)
    .getByRole('button', { name: /^(Save|保存)$/ })
    .click()
  await expect(noteCard(page, notes.missing.id).locator('.markdown-reader-note-body')).toHaveText(
    'Edited unresolved review'
  )
  await page.screenshot({
    path: testInfo.outputPath('edited-unresolved-review.png'),
    animations: 'disabled'
  })
}

async function deleteUnresolvedNote(page: Page, id: string) {
  await chooseFromMenu(page, id, /^(Delete|删除)$/)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Delete|确认删除)$/ })
    .click()
  await expect(noteCard(page, id)).toHaveCount(0)
  await expect(noteGroup(page, OUTDATED)).not.toContainText('1')
}

test('local Markdown notes remain accessible after source anchors change', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  const context = await getActiveWorktreeContext(orcaPage)
  const file = path.join(context.rootPath, 'anchor-review.md')
  writeFileSync(file, SOURCE)
  try {
    const notes = await seedNotes(orcaPage, context.worktreeId)
    await openMarkdownFixture(orcaPage, context, file)
    await exerciseNotes(orcaPage, notes, testInfo)
    await deleteUnresolvedNote(orcaPage, notes.missing.id)
    expect(readFileSync(file, 'utf8')).toBe(SOURCE)
    expect(
      await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.isVisible() || w.isFocused())
      )
    ).toBe(false)
  } finally {
    rmSync(file, { force: true })
  }
})

test('remote Markdown notes persist edits and deletion on their execution host', async ({
  orcaAppExtraEnv
}, testInfo) => {
  // Two isolated Electron runtimes plus an optional authenticated SSH forward.
  test.setTimeout(240_000)
  const root = mkdtempSync(path.join(os.tmpdir(), 'orca-markdown-anchor-'))
  const project = path.join(root, 'review-project')
  mkdirSync(project)
  writeFileSync(path.join(project, 'anchor-review.md'), SOURCE)
  const host = await launchHeadlessPairedRuntimeHost({ extraEnv: orcaAppExtraEnv })
  let client: Awaited<ReturnType<typeof launchPairedElectronClient>> | undefined
  let tunnel: { args: string[]; directory: string; target: string } | undefined
  try {
    let offer = host.offer
    const target = process.env.ORCA_E2E_MARKDOWN_SSH_TARGET
    if (target) {
      const decoded = decodePairingOffer(offer.pairingUrl)
      const endpoint = new URL(decoded.endpoint)
      const reservation = await reserveLocalPort()
      await reservation.release()
      const directory = mkdtempSync(path.join(os.tmpdir(), 'orma-'))
      const args = [
        '-S',
        path.join(directory, 'control'),
        '-p',
        process.env.ORCA_E2E_MARKDOWN_SSH_PORT ?? '22',
        '-oBatchMode=yes',
        '-oStrictHostKeyChecking=yes'
      ]
      const identity = process.env.ORCA_E2E_MARKDOWN_SSH_IDENTITY
      const knownHosts = process.env.ORCA_E2E_MARKDOWN_SSH_KNOWN_HOSTS
      if (identity) {
        args.push('-i', identity, '-oIdentitiesOnly=yes')
      }
      if (knownHosts) {
        args.push('-o', `UserKnownHostsFile=${knownHosts}`)
      }
      tunnel = { args, directory, target }
      const forward = runProcessSync({
        program: 'ssh',
        args: [
          ...args,
          '-M',
          '-fNT',
          '-oExitOnForwardFailure=yes',
          '-L',
          `127.0.0.1:${reservation.port}:${endpoint.hostname}:${endpoint.port}`,
          target
        ],
        timeoutMs: 15_000,
        maxOutputBytes: 1024 * 1024
      })
      if (forward.code !== 0) {
        throw new Error(`SSH forward failed: ${forward.stderr}`)
      }
      endpoint.hostname = '127.0.0.1'
      endpoint.port = String(reservation.port)
      offer = { pairingUrl: encodePairingOffer({ ...decoded, endpoint: endpoint.toString() }) }
    }
    await testInfo.attach('transport', {
      body: target ? 'Authenticated SSH TCP forward' : 'Loopback paired runtime',
      contentType: 'text/plain'
    })
    const added = await host.client.call<{ repo: Repo }>('repo.add', {
      path: project,
      kind: 'folder'
    })
    const listed = await host.client.call<{ worktrees: Worktree[] }>('worktree.list', {
      repo: `id:${added.result.repo.id}`
    })
    const worktree = listed.result.worktrees[0]!
    const base = {
      worktreeId: worktree.id,
      filePath: 'anchor-review.md',
      source: 'markdown' as const,
      side: 'modified' as const,
      createdAt: 1
    }
    const notes = {
      missing: {
        ...base,
        id: 'missing-anchor',
        lineNumber: 2,
        selectedText: 'Removed text',
        body: 'Original review body'
      },
      moved: {
        ...base,
        id: 'moved-anchor',
        lineNumber: 999,
        selectedText: 'Moved text',
        body: 'Moved review body'
      },
      normal: {
        ...base,
        id: 'normal-anchor',
        lineNumber: 3,
        selectedText: 'Remaining text',
        body: 'Unchanged review body'
      }
    }
    await host.client.call('worktree.set', {
      worktree: `id:${worktree.id}`,
      diffComments: Object.values(notes)
    })
    client = await launchPairedElectronClient(offer, testInfo, 'markdown-review-host')
    await waitForPairedClientWorktree(client.page, worktree.id)
    await client.page.evaluate(
      ({ id, environmentId }) =>
        window.__store!.getState().setActiveWorktree(id, `runtime:${environmentId}`),
      { id: worktree.id, environmentId: client.environmentId }
    )
    await expect(
      client.page.getByRole('textbox', { name: /^(Terminal input|终端输入)$/ })
    ).toBeVisible()
    await client.page.getByRole('button', { name: 'anchor-review.md', exact: true }).dblclick()
    await exerciseNotes(client.page, notes, testInfo)
    const updated = await host.client.call<{ worktree: Worktree }>('worktree.show', {
      worktree: `id:${worktree.id}`
    })
    expect(
      updated.result.worktree.diffComments?.find((note) => note.id === notes.missing.id)?.body
    ).toBe('Edited unresolved review')
    expect(
      updated.result.worktree.diffComments?.find((note) => note.id === notes.moved.id)
    ).toMatchObject(notes.moved)
    await noteGroup(client.page, OPEN).click()
    const moved = noteCard(client.page, notes.moved.id)
    await moved.click()
    await moved.getByRole('button', { name: /^(Reply|回复)$/ }).click()
    await moved.locator('textarea').fill('Reply from the client')
    await moved
      .getByRole('button', { name: /^(Reply|回复)$/ })
      .last()
      .click()
    await expect(moved.locator('.markdown-reader-reply')).toContainText('Reply from the client')
    await chooseFromMenu(client.page, notes.moved.id, /^(Edit|编辑)$/)
    await moved.locator('textarea').fill('Edited after its reply')
    await moved.getByRole('button', { name: /^(Save|保存)$/ }).click()
    await noteCard(client.page, notes.normal.id).click()
    await noteCard(client.page, notes.normal.id)
      .getByRole('button', { name: /^(Resolve|解决)$/ })
      .click()
    await expect(noteCard(client.page, notes.normal.id)).toHaveCount(0)
    await expect
      .poll(async () => {
        const shown = await host.client.call<{ worktree: Worktree }>('worktree.show', {
          worktree: `id:${worktree.id}`
        })
        const kept = shown.result.worktree.diffComments ?? []
        const threaded = kept.find((note) => note.id === notes.moved.id)
        return {
          body: threaded?.body,
          replies: threaded?.replies?.map((reply) => reply.body),
          resolved: Boolean(kept.find((note) => note.id === notes.normal.id)?.resolved)
        }
      })
      .toEqual({
        body: 'Edited after its reply',
        replies: ['Reply from the client'],
        resolved: true
      })
    await client.page.screenshot({
      path: testInfo.outputPath('remote-note-thread.png'),
      animations: 'disabled'
    })
    await noteGroup(client.page, OUTDATED).click()
    await deleteUnresolvedNote(client.page, notes.missing.id)
    await expect
      .poll(async () => {
        const readback = await host.client.call<{ worktree: Worktree }>('worktree.show', {
          worktree: `id:${worktree.id}`
        })
        return readback.result.worktree.diffComments?.map((note) => note.id).sort()
      })
      .toEqual([notes.moved.id, notes.normal.id].sort())
    const deleted = await host.client.call<{ worktree: Worktree }>('worktree.show', {
      worktree: `id:${worktree.id}`
    })
    expect(readFileSync(path.join(project, 'anchor-review.md'), 'utf8')).toBe(SOURCE)
    expect(
      await client.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.isVisible() || w.isFocused())
      )
    ).toBe(false)
    await testInfo.attach('host-readback', {
      body: JSON.stringify(deleted.result.worktree.diffComments),
      contentType: 'application/json'
    })
  } finally {
    await client?.dispose()
    if (tunnel) {
      const closed = runProcessSync({
        program: 'ssh',
        args: [...tunnel.args, '-O', 'exit', tunnel.target],
        timeoutMs: 5_000,
        maxOutputBytes: 1024 * 1024
      })
      rmSync(tunnel.directory, { recursive: true, force: true })
      expect(closed.code).toBe(0)
    }
    await host.dispose()
    rmSync(root, { recursive: true, force: true })
  }
})
