import type {
  Code,
  Definition,
  Html,
  Image,
  ImageReference,
  Nodes,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent
} from 'mdast'
import type { Extension as FromMarkdownExtension } from 'mdast-util-from-markdown'
import type {
  Construct,
  Extension as SyntaxExtension,
  State,
  TokenizeContext
} from 'micromark-util-types'
import remarkParse from 'remark-parse'
import { unified, type Processor } from 'unified'
import {
  matchMarkdownEmbedTag,
  mentionsMarkdownEmbedTag,
  replaceMarkdownEmbedTags
} from './embed-tag'
import {
  markdownEmbedTagCode,
  unmarkedImagePath,
  type MarkdownEmbedTagCode
} from './embed-tag-code'
import { mentionsLayoutTag } from './layout-tag'
import { paragraphOf } from './paragraph-run'
import { layOutTagsInHtml, layOutTree, layoutTagSyntax } from './remark-layout-tags'
import { styleTableCells } from './table-cells'

const TOKEN = 'markdownEmbedTag'
// The parser finds the lines of a block by the tokens inside it.
const DATA = 'markdownEmbedTagData'
const LESS_THAN = 60
const VIRTUAL_SPACE = -1

declare module 'micromark-util-types' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface.
  interface TokenTypeMap {
    markdownEmbedTag: 'markdownEmbedTag'
    markdownEmbedTagData: 'markdownEmbedTagData'
  }
}

const isLineEnding = (code: number | null): boolean => code !== null && code < -2
const isSpace = (code: number | null): boolean =>
  code === -2 || code === VIRTUAL_SPACE || code === 32

/** Stands before the line ending of a line that the containing quote or list goes on with. */
const continues: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    return (code) => {
      if (!isLineEnding(code)) {
        return nok(code)
      }
      effects.enter('lineEnding')
      effects.consume(code)
      effects.exit('lineEnding')
      return (next) => (this.parser.lazy[this.now().line] ? nok(next) : ok(next))
    }
  }
}

/**
 * The tags of one document. Whether a tag is ever closed is read from the whole source before any
 * of it is taken: a block that takes lines and then gives them back has already hidden the lists
 * and quotes among them.
 */
function embedTagSyntax(source: string, takesRest: boolean): SyntaxExtension {
  const construct = (inText: boolean): Construct => ({
    name: TOKEN,
    concrete: !inText,
    tokenize(this: TokenizeContext, effects, ok, nok) {
      const { offset } = this.now()
      const end = matchMarkdownEmbedTag(source, offset, takesRest && !inText)?.end ?? offset
      // Text beside the tag makes the line a paragraph.
      const stands =
        end > offset && (inText || /[ \t]*(?:[\r\n]|$)/y.test(source.slice(end, end + 200)))
      let left = 0
      const lineStart: State = (code) => {
        left = end - this.now().offset
        if (left <= 0 || code === null || isLineEnding(code)) {
          return lineEnd(code)
        }
        effects.enter(DATA)
        return data(code)
      }
      const data: State = (code) => {
        if (left <= 0 || code === null || isLineEnding(code)) {
          effects.exit(DATA)
          return lineEnd(code)
        }
        left -= code === VIRTUAL_SPACE ? 0 : 1
        effects.consume(code)
        return data
      }
      const lineEnd: State = (code) => {
        if (left <= 0) {
          return finish(code)
        }
        if (inText) {
          return code === null ? nok(code) : nextLine(code)
        }
        return effects.check(continues, nextLine, finish)(code)
      }
      const nextLine: State = (code) => {
        effects.enter('lineEnding')
        effects.consume(code)
        effects.exit('lineEnding')
        return lineStart
      }
      const finish: State = (code) => {
        effects.exit(TOKEN)
        return isSpace(code) && !inText ? trailing(code) : ok(code)
      }
      const trailing: State = (code) => {
        effects.enter('whitespace')
        return space(code)
      }
      const space: State = (code) => {
        if (isSpace(code)) {
          effects.consume(code)
          return space
        }
        effects.exit('whitespace')
        return ok(code)
      }
      return (code) => {
        if (!stands) {
          return nok(code)
        }
        effects.enter(TOKEN)
        if (this.interrupt && !inText) {
          effects.consume(code)
          effects.exit(TOKEN)
          return ok
        }
        return lineStart(code)
      }
    }
  })
  return { flow: { [LESS_THAN]: construct(false) }, text: { [LESS_THAN]: construct(true) } }
}

function readTag(written: string, takesRest: boolean): MarkdownEmbedTagCode {
  const tag = matchMarkdownEmbedTag(written, 0, takesRest)
  // Only a quote or list that ends inside the tag leaves it open here.
  return tag ? markdownEmbedTagCode(tag, written) : { language: 'html', value: written }
}

const embedTagFromMarkdown = (takesRest: boolean): FromMarkdownExtension => ({
  enter: {
    [TOKEN](token) {
      this.enter({ type: 'code', lang: null, meta: null, value: '' }, token)
    }
  },
  exit: {
    [TOKEN](token) {
      const node = this.stack.at(-1)
      if (node?.type === 'code') {
        const { language, value } = readTag(this.sliceSerialize(token), takesRest)
        node.lang = language
        node.value = value
      }
      this.exit(token)
    }
  }
})

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const lineBreaks = (text: string): number => text.split('\n').length - 1

/**
 * A tag inside other HTML, where the block the HTML parser knows has to stand for it. It takes as
 * many lines as the tag did: the parser counts them for everything after it.
 */
function rewriteHtml(node: Html): void {
  node.value = styleTableCells(layOutTagsInHtml(node.value))
  if (mentionsMarkdownEmbedTag(node.value)) {
    node.value = replaceMarkdownEmbedTags(node.value, (tag, written) => {
      const { language, value } = markdownEmbedTagCode(tag, written)
      const code = `<pre><code class="language-${language}">${escapeHtml(value)}</code></pre>`
      return code + '\n'.repeat(Math.max(0, lineBreaks(written) - lineBreaks(code)))
    })
  }
}

const isCode = (node: Nodes): node is Code => node.type === 'code'

/** A block cannot be shown inside a paragraph, so the text around it becomes paragraphs of its own. */
function splitParagraph(paragraph: Paragraph): RootContent[] {
  const parts: RootContent[] = []
  let run: PhrasingContent[] = []
  for (const child of paragraph.children) {
    if (isCode(child)) {
      parts.push(...paragraphOf(run), child)
      run = []
    } else {
      run.push(child)
    }
  }
  return [...parts, ...paragraphOf(run)]
}

type Definitions = ReadonlyMap<string, Definition>

function definitionsIn(node: Nodes, found = new Map<string, Definition>()): Definitions {
  if (node.type === 'definition' && !found.has(node.identifier)) {
    found.set(node.identifier, node)
  } else if ('children' in node) {
    node.children.forEach((child) => definitionsIn(child, found))
  }
  return found
}

/** The image itself where its address is written with Feishu's mark: a link may share the definition. */
function unmarkedImage(
  { alt, identifier, position }: ImageReference,
  definitions: Definitions
): Image | null {
  const { url, title } = definitions.get(identifier) ?? { url: '' }
  const unmarked = unmarkedImagePath(url)
  return unmarked === url ? null : { type: 'image', url: unmarked, title, alt, position }
}

function placeTags(node: Nodes, definitions: Definitions): void {
  if (node.type === 'html') {
    rewriteHtml(node)
  } else if (node.type === 'image') {
    node.url = unmarkedImagePath(node.url)
  } else if ('children' in node) {
    const siblings: Nodes[] = node.children
    for (let index = siblings.length - 1; index >= 0; index -= 1) {
      const child = siblings[index]
      placeTags(child, definitions)
      if (child.type === 'imageReference') {
        siblings[index] = unmarkedImage(child, definitions) ?? child
      } else if (
        child.type === 'paragraph' &&
        node.type !== 'paragraph' &&
        child.children.some(isCode)
      ) {
        siblings.splice(index, 1, ...splitParagraph(child))
      }
    }
  }
}

const placeAllTags = (tree: Root): void => placeTags(tree, definitionsIn(tree))

/** Only the tags inside other HTML, for a list with a plugin in it that turns such tags into text. */
export const remarkEmbedTagsInHtml = (): ((tree: Root) => void) => placeAllTags

/**
 * Reads Feishu's `html5-block` and `whiteboard` tags as the fences that show the same thing, and
 * its `callout`, `grid` and `column` tags as blocks around what is between them. The end of a text
 * closes the last of the former with `takesRest`, and of the latter while it is `growing`. Runs before
 * the plugins that look at raw HTML, and after the ones that replace the parser.
 */
export function remarkEmbedTags(
  this: Processor,
  { takesRest = false, growing = takesRest }: { takesRest?: boolean; growing?: boolean } = {}
): (tree: Root) => void {
  const parse = this.parser
  if (parse) {
    this.parser = (source, file) => {
      const isLaidOut = mentionsLayoutTag(source)
      if (!isLaidOut && !mentionsMarkdownEmbedTag(source)) {
        return parse(source, file)
      }
      // Offsets count from after a byte order mark.
      const text = source.replace(/^\ufeff/, '')
      const { settings, micromarkExtensions = [], fromMarkdownExtensions = [] } = this.data()
      const tree = unified()
        .use(remarkParse)
        .data({
          settings,
          micromarkExtensions: [
            ...micromarkExtensions,
            embedTagSyntax(text, takesRest),
            ...(isLaidOut ? [layoutTagSyntax(text)] : [])
          ],
          fromMarkdownExtensions: [...fromMarkdownExtensions, embedTagFromMarkdown(takesRest)]
        })
        .parse(source)
      if (isLaidOut) {
        layOutTree(tree, growing)
      }
      return tree
    }
  }
  return placeAllTags
}
