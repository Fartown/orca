import { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize'
import { GITHUB_CALLOUT_SANITIZE_ATTRIBUTE } from '../github/markdown/github-callouts'
import { LAYOUT_ATTRIBUTES, LAYOUT_CLASSES } from '../markdown-embed-blocks/layout-look'
import { CELL_ATTRIBUTES, COLUMN_TAGS } from '../markdown-embed-blocks/table-cells'
import { TEXT_COLORS } from '../markdown-embed-blocks/text-colors'

export const commentMarkdownSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    'details',
    'summary',
    'sub',
    'sup',
    'ins',
    'u',
    'kbd',
    ...COLUMN_TAGS
  ],
  attributes: {
    ...defaultSchema.attributes,
    a: [...(defaultSchema.attributes?.a ?? []), 'href', 'title'],
    blockquote: [
      ...(defaultSchema.attributes?.blockquote ?? []),
      GITHUB_CALLOUT_SANITIZE_ATTRIBUTE
    ],
    details: [...(defaultSchema.attributes?.details ?? []), 'open'],
    img: [...(defaultSchema.attributes?.img ?? []), 'src', 'alt', 'title', 'width', 'height'],
    input: [...(defaultSchema.attributes?.input ?? []), 'type', 'checked', 'disabled'],
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', 'language-math', 'math-inline', 'math-display']
    ],
    span: [
      ...(defaultSchema.attributes?.span ?? []),
      ['className', 'language-math', 'math-inline', 'math-display', 'whitespace-pre-wrap'],
      ['style', TEXT_COLORS]
    ],
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      [
        'className',
        'language-math',
        'math-inline',
        'math-display',
        'whitespace-pre-wrap',
        ...LAYOUT_CLASSES
      ],
      ...LAYOUT_ATTRIBUTES
    ],
    td: [...(defaultSchema.attributes?.td ?? []), 'align', ...CELL_ATTRIBUTES],
    th: [...(defaultSchema.attributes?.th ?? []), 'align', ...CELL_ATTRIBUTES]
  },
  protocols: {
    ...defaultSchema.protocols,
    // Allow file links through sanitize for native chat; other surfaces still strip them in URL transformation.
    href: [...(defaultSchema.protocols?.href ?? []), 'file'],
    src: [...(defaultSchema.protocols?.src ?? []), 'data', 'blob', 'orca-jira-image']
  }
}

export const commentMarkdownAllowedTagNames: ReadonlySet<string> = new Set(
  (commentMarkdownSanitizeSchema.tagNames ?? []).map((name) => name.toLowerCase())
)
