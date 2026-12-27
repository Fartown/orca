import type { Options as ReactMarkdownOptions } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Root } from 'hast'
import { visitParents } from 'unist-util-visit-parents'
import { remarkMarkdownDocLinks } from '../../markdown/documents/markdown-doc-links'
import { MARKDOWN_FRONT_MATTER_FORMATS } from '../../markdown/source-scanning/markdown-frontmatter'
import { GITHUB_CALLOUT_SANITIZE_ATTRIBUTE } from '../../../../../../shared/github/markdown/github-callouts'
import {
  LAYOUT_ATTRIBUTES,
  LAYOUT_CLASSES
} from '../../../../../../shared/markdown-embed-blocks/layout-look'
import { remarkEmbedTags } from '../../../../../../shared/markdown-embed-blocks/remark-embed-tags'
import {
  CELL_ATTRIBUTES,
  COLUMN_TAGS
} from '../../../../../../shared/markdown-embed-blocks/table-cells'
import { TEXT_COLORS } from '../../../../../../shared/markdown-embed-blocks/text-colors'
import { remarkGitHubCallouts } from '../../../../../../shared/markdown/remark-github-callouts'
import { remarkLineBreaks } from '../../../../../../shared/markdown/remark-line-breaks'
import { remarkSkipImpossibleGfm } from '../../../../../../shared/markdown/remark-gfm-probes'
import { remarkGfmTagFilter } from '../../../../../../shared/markdown/remark-gfm-tag-filter'
import { remarkAutolinkLiteralProseBoundary } from '@/lib/markdown/remark-autolink-literal-prose-boundary'
import { rehypePierreHighlight } from '@/lib/markdown/markdown-code-highlight'
import { MARKDOWN_MATH_KATEX_SETTINGS } from '../../../../../../shared/markdown/markdown-math-rules'
import { remarkSingleDollarMath } from '../../../../../../shared/markdown/chat-markdown-math'
import { splitLongLayoutBlocks } from '@/markdown-embed-blocks/long-layout-blocks'
import { rehypeCellRoom } from '@/components/markdown-reader/tables/cell-room'
import { rehypeTextColors } from '@/markdown-embed-blocks/text-colors'
import {
  escapeLiteralPercent,
  filesystemPathToFileUri
} from '../../../../../../shared/file-links/file-uri-path'
import { toSameFolderFileLinkHref } from '../../../../../../shared/file-links/file-link-location'

const WINDOWS_DRIVE_PATH_PATTERN = /^[A-Za-z]:[\\/]/

function windowsDriveHrefToFileUri(rawHref: string): string {
  const suffixIndex = rawHref.search(/[?#]/)
  const pathPart = suffixIndex === -1 ? rawHref : rawHref.slice(0, suffixIndex)
  const suffix = suffixIndex === -1 ? '' : rawHref.slice(suffixIndex)
  let decodedPath = pathPart
  try {
    // Decode existing %XX escapes once while leaving bare % (e.g. 100%.md) literal before encoding.
    decodedPath = decodeURIComponent(escapeLiteralPercent(pathPart))
  } catch {
    decodedPath = pathPart
  }
  const baseUri = filesystemPathToFileUri(decodedPath)
  if (!suffix) {
    return baseUri
  }
  const url = new URL(baseUri)
  if (suffix.startsWith('#')) {
    url.hash = suffix
    return url.toString()
  }
  const hashIndex = suffix.indexOf('#')
  url.search = hashIndex === -1 ? suffix : suffix.slice(0, hashIndex)
  if (hashIndex !== -1) {
    url.hash = suffix.slice(hashIndex)
  }
  return url.toString()
}

type MdastNodeLike = { type?: unknown; url?: unknown; children?: unknown }

function isMdastNodeLike(value: unknown): value is MdastNodeLike {
  return typeof value === 'object' && value !== null
}

// Keep local file destinations from being mistaken for URL protocols by the sanitizer.
function remarkLocalFileLinks() {
  return (tree: unknown) => {
    const visit = (node: unknown): void => {
      if (!isMdastNodeLike(node)) {
        return
      }
      if (
        (node.type === 'link' || node.type === 'image' || node.type === 'definition') &&
        typeof node.url === 'string'
      ) {
        const url = node.url
        if (WINDOWS_DRIVE_PATH_PATTERN.test(url)) {
          try {
            node.url = windowsDriveHrefToFileUri(url)
          } catch {
            node.url = ''
          }
        } else if (node.type !== 'image') {
          node.url = toSameFolderFileLinkHref(url)
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          visit(child)
        }
      }
    }
    visit(tree)
  }
}

// Why: GitHub links also jump to `<a name>`; as an id it goes through the same sanitizer and anchor lookup.
function rehypeNamedAnchorIds() {
  return (tree: Root): void => {
    visitParents(tree, 'element', ({ tagName, properties }) => {
      if (tagName === 'a' && properties.name && !properties.id) {
        properties.id = properties.name
      }
    })
  }
}

// Authored ids are prefixed by the sanitizer; heading slugs are not.
export const MARKDOWN_PREVIEW_HTML_ID_PREFIX = 'user-content-'

const markdownPreviewSanitizeSchema = {
  ...defaultSchema,
  clobberPrefix: MARKDOWN_PREVIEW_HTML_ID_PREFIX,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    'details',
    'summary',
    'kbd',
    'sub',
    'sup',
    'ins',
    'u',
    'mark',
    'abbr',
    'figure',
    'figcaption',
    ...COLUMN_TAGS
  ],
  protocols: {
    ...defaultSchema.protocols,
    // Why: keep file:// through sanitize so the click handler can open the target.
    href: [...(defaultSchema.protocols?.href ?? []), 'file', 'tel'],
    // attachment: is inert in a browser; notebook cells map it to the cell's own image data.
    // A picture inside the document (data:) runs nothing: only `img` keeps its src.
    src: [...(defaultSchema.protocols?.src ?? []), 'file', 'attachment', 'data']
  },
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'id'],
    a: [...(defaultSchema.attributes?.a ?? []), 'href', 'title'],
    abbr: ['title'],
    blockquote: [
      ...(defaultSchema.attributes?.blockquote ?? []),
      GITHUB_CALLOUT_SANITIZE_ATTRIBUTE
    ],
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', /^language-[\w-]+$/, 'math-inline', 'math-display']
    ],
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      ['className', /^language-[\w-]+$/, ...LAYOUT_CLASSES],
      ...LAYOUT_ATTRIBUTES,
      'align'
    ],
    details: [
      ...(defaultSchema.attributes?.details ?? []),
      'open',
      ['className', 'orca-details'],
      ['dataOrcaToggle', 'heading-1', 'heading-2', 'heading-3', 'heading-4', 'heading-5']
    ],
    h1: [...(defaultSchema.attributes?.h1 ?? []), 'id'],
    h2: [...(defaultSchema.attributes?.h2 ?? []), 'id'],
    h3: [...(defaultSchema.attributes?.h3 ?? []), 'id'],
    h4: [...(defaultSchema.attributes?.h4 ?? []), 'id'],
    h5: [...(defaultSchema.attributes?.h5 ?? []), 'id'],
    h6: [...(defaultSchema.attributes?.h6 ?? []), 'id'],
    img: [...(defaultSchema.attributes?.img ?? []), 'src', 'alt', 'title', 'width', 'height'],
    input: [...(defaultSchema.attributes?.input ?? []), 'type', 'checked', 'disabled'],
    pre: [...(defaultSchema.attributes?.pre ?? []), ['className', /^language-[\w-]+$/]],
    span: [
      ...(defaultSchema.attributes?.span ?? []),
      ['className', /^hljs(?:-[\w-]+)?$/],
      ['style', TEXT_COLORS]
    ],
    td: [...(defaultSchema.attributes?.td ?? []), 'align', ...CELL_ATTRIBUTES],
    th: [...(defaultSchema.attributes?.th ?? []), 'align', ...CELL_ATTRIBUTES]
  }
}

type MarkdownPluginList = NonNullable<ReactMarkdownOptions['remarkPlugins']>
export const MARKDOWN_REMARK_PLUGINS: MarkdownPluginList = [
  remarkGfm,
  remarkSkipImpossibleGfm,
  remarkAutolinkLiteralProseBoundary,
  remarkCjkFriendly,
  // Before the plugins that rewrite raw HTML, and after the one that replaces the parser.
  remarkEmbedTags,
  remarkGitHubCallouts,
  remarkLineBreaks,
  remarkGfmTagFilter,
  [remarkFrontmatter, MARKDOWN_FRONT_MATTER_FORMATS],
  // Single dollars follow chat's rule so prices stay prose; remark-math keeps `$$`.
  [remarkMath, { singleDollarTextMath: false }],
  remarkSingleDollarMath,
  remarkLocalFileLinks,
  remarkMarkdownDocLinks
]
export const MARKDOWN_REHYPE_NORMALIZATION_PLUGINS: MarkdownPluginList = [
  rehypeNamedAnchorIds,
  [rehypeSanitize, markdownPreviewSanitizeSchema],
  rehypeTextColors,
  rehypeCellRoom,
  splitLongLayoutBlocks,
  rehypeSlug
]
export const MARKDOWN_REHYPE_EXPANSION_PLUGINS: MarkdownPluginList = [
  rehypePierreHighlight,
  [rehypeKatex, MARKDOWN_MATH_KATEX_SETTINGS]
]

// Sanitize raw HTML before math and syntax expansion.
export const MARKDOWN_REHYPE_PLUGINS: MarkdownPluginList = [
  rehypeRaw,
  ...MARKDOWN_REHYPE_NORMALIZATION_PLUGINS,
  ...MARKDOWN_REHYPE_EXPANSION_PLUGINS
]
