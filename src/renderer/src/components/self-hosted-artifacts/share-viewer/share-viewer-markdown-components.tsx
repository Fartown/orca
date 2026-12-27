import React from 'react'
import type { Components } from 'react-markdown'
import { ReaderCodeBlock } from '@/components/markdown-reader/code-block/ReaderCodeBlock'
import { MARKDOWN_DOC_LINK_PREFIX } from '@/components/editor/markdown/documents/markdown-doc-links'
import { useTranslate } from '@/i18n/use-translate'
import { MarkdownGitHubCallout } from '@/components/comment-markdown/markdown-github-callout'
import { readGitHubCalloutKind } from '../../../../../shared/github/markdown/github-callouts'
import { MarkdownEmbedBlock } from '@/markdown-embed-blocks/MarkdownEmbedBlock'
import { SvgFileBoard, soleSvgImage } from '@/markdown-embed-blocks/SvgFileBoard'
import { markdownEmbedCode } from '@/markdown-embed-blocks/embed-fence'
import { embedQuote } from '@/markdown-embed-blocks/embed-quote'
import { ShareCommentBlock, ShareCommentListItem, shareCommentText } from './ShareCommentBlock'
import { copyShareText } from './reader/copy-share-text'
import { SHARE_COMMENT_CHROME_ATTRIBUTE } from './share-comment-blocks'
import { ShareAnchorContext, ShareOpenContext, ShareTitleContext } from './share-document-context'
import { renderShareMermaid } from './share-embed-surface'
import { ShareImage } from './ShareImageViewer'
import { isShareViewerLocalHref } from './viewer-document'

// Why module-level: components declared inside the page get a new identity per render, so
// react-markdown would remount every link and code block whenever the theme flips.
export const ShareDarkContext = React.createContext(false)

/** Another Markdown file of the same share, at a heading or not. */
const SHARED_DOCUMENT = /^(?!https?:|\/\/)[^?#]*\.(?:md|mdx|markdown)(?:#.*)?$/i

const isPlainPress = (event: React.MouseEvent): boolean =>
  !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

/** An address as it is read; one that is not well formed stays as it is. */
function readable(href: string): string {
  try {
    return decodeURI(href)
  } catch {
    return href
  }
}

/** A path that leads above the folder that the link shares. */
function isOutsideShare(href: string): boolean {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) {
    return false
  }
  const [, token] = window.location.pathname.split('/')
  return !new URL(href, window.location.href).pathname.startsWith(`/${token}/`)
}

const ShareLink: NonNullable<Components['a']> = function ShareLink({
  node: _node,
  href,
  children,
  ...props
}) {
  const t = useTranslate()
  const navigateToAnchor = React.useContext(ShareAnchorContext)
  const open = React.useContext(ShareOpenContext)
  // Why: local file links and `[[document]]` links resolve only inside Orca, not on a share link.
  // One that the sanitizer took the address from is no link either.
  if (!href || isShareViewerLocalHref(href) || href.startsWith(MARKDOWN_DOC_LINK_PREFIX)) {
    return <span>{children}</span>
  }
  if (href.startsWith('#')) {
    return (
      <a
        {...props}
        href={href}
        onClick={(event) => {
          if (isPlainPress(event)) {
            event.preventDefault()
            navigateToAnchor(href.slice(1))
          }
        }}
      >
        {children}
      </a>
    )
  }
  if (isOutsideShare(href)) {
    return (
      <span
        className="share-link-outside"
        title={t('markdownReader.page.outsideLink', 'Not part of what is shared')}
      >
        {children} <small>{readable(href)}</small>
      </span>
    )
  }
  // A document of this share opens in its place, and all else beside it.
  const external = !SHARED_DOCUMENT.test(href) && !/^(?:mailto|tel):/i.test(href)
  return (
    <a
      {...props}
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      onClick={(event) => {
        if (external || !isPlainPress(event)) {
          return
        }
        const url = new URL(event.currentTarget.href)
        if (url.pathname === window.location.pathname && url.hash) {
          event.preventDefault()
          navigateToAnchor(url.hash.slice(1))
        } else if (open(url)) {
          event.preventDefault()
        }
      }}
    >
      {children}
    </a>
  )
}

const ShareCode: NonNullable<Components['code']> = function ShareCode({
  node: _node,
  className,
  children,
  ...props
}) {
  const embed = markdownEmbedCode(_node)
  if (embed) {
    return <MarkdownEmbedBlock {...embed} />
  }
  return /language-mermaid/.test(className || '') ? (
    renderShareMermaid(String(children).trimEnd())
  ) : (
    <code className={className} {...props}>
      {children}
    </code>
  )
}

// Same copy button as the app's preview; a board and a page copy their source from their own tools.
const SharePre: NonNullable<Components['pre']> = ({ node, children, ...props }) => {
  const quote = embedQuote(node)
  return (
    <ShareCommentBlock node={node} quote={quote}>
      {quote === undefined ? <ReaderCodeBlock {...props}>{children}</ReaderCodeBlock> : children}
    </ShareCommentBlock>
  )
}

// Blocks a reader can comment on; each is found again by its source lines.
const ShareParagraph: NonNullable<Components['p']> = ({ node, ...props }) => {
  const image = soleSvgImage(node)
  return (
    <ShareCommentBlock node={node} quote={embedQuote(node)}>
      {image ? <SvgFileBoard {...image} image={<p {...props} />} /> : <p {...props} />}
    </ShareCommentBlock>
  )
}
const ShareH1: NonNullable<Components['h1']> = function ShareH1({ node, children, ...props }) {
  const title = React.useContext(ShareTitleContext)
  const isTitle = title !== null && node?.position?.start.line === title.line
  const heading = (
    <ShareCommentBlock node={node}>
      <h1 {...props} title={isTitle ? title.tip : undefined}>
        {children}
        {isTitle ? null : <SectionLink id={props.id} />}
      </h1>
    </ShareCommentBlock>
  )
  return isTitle ? (
    <>
      <div className="share-title">{heading}</div>
      {title.below}
    </>
  ) : (
    heading
  )
}

/** Copies the address of a section, and is in no selection, search or comment. */
function SectionLink({ id }: { id: string | undefined }): React.JSX.Element | null {
  const t = useTranslate()
  const navigate = React.useContext(ShareAnchorContext)
  if (!id) {
    return null
  }
  const label = t('markdownReader.contents.copyLink', 'Copy a link to this section')
  const anchor = encodeURIComponent(id)
  return (
    <a
      href={`#${anchor}`}
      className="share-section-link"
      aria-label={label}
      title={label}
      data-orca-export-hide="true"
      {...{ [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }}
      onClick={(event) => {
        event.preventDefault()
        navigate(anchor)
        void copyShareText(
          new URL(`#${anchor}`, location.href).href,
          t('markdownReader.page.copiedLink', 'The link to this section is copied'),
          t
        )
      }}
    >
      #
    </a>
  )
}

const ShareH2: NonNullable<Components['h2']> = ({ node, children, ...props }) => (
  <ShareCommentBlock node={node}>
    <h2 {...props}>
      {children}
      <SectionLink id={props.id} />
    </h2>
  </ShareCommentBlock>
)
const ShareH3: NonNullable<Components['h3']> = ({ node, children, ...props }) => (
  <ShareCommentBlock node={node}>
    <h3 {...props}>
      {children}
      <SectionLink id={props.id} />
    </h3>
  </ShareCommentBlock>
)
const ShareH4: NonNullable<Components['h4']> = ({ node, children, ...props }) => (
  <ShareCommentBlock node={node}>
    <h4 {...props}>
      {children}
      <SectionLink id={props.id} />
    </h4>
  </ShareCommentBlock>
)
const ShareH5: NonNullable<Components['h5']> = ({ node, children, ...props }) => (
  <ShareCommentBlock node={node}>
    <h5 {...props}>
      {children}
      <SectionLink id={props.id} />
    </h5>
  </ShareCommentBlock>
)
const ShareH6: NonNullable<Components['h6']> = ({ node, children, ...props }) => (
  <ShareCommentBlock node={node}>
    <h6 {...props}>
      {children}
      <SectionLink id={props.id} />
    </h6>
  </ShareCommentBlock>
)
const ShareTable: NonNullable<Components['table']> = ({ node, ...props }) => (
  <ShareCommentBlock node={node}>
    <div className="tableWrapper scrollbar-editor">
      <table {...props} />
    </div>
  </ShareCommentBlock>
)

const ShareBlockquote: NonNullable<Components['blockquote']> = ({ node, children, ...props }) => {
  const calloutKind = readGitHubCalloutKind(node?.properties.dataCallout)
  return calloutKind ? (
    <MarkdownGitHubCallout kind={calloutKind}>{children}</MarkdownGitHubCallout>
  ) : (
    <blockquote {...props}>{children}</blockquote>
  )
}

// Why the line: a comment on a cell names that row's source line, not the whole table.
const ShareTableRow: NonNullable<Components['tr']> = ({ node, ...props }) => (
  <tr {...props} data-source-line={node?.position?.start.line} />
)

export const SHARE_MARKDOWN_COMPONENTS: Components = {
  tr: ShareTableRow,
  a: ShareLink,
  code: ShareCode,
  pre: SharePre,
  blockquote: ShareBlockquote,
  p: ShareParagraph,
  h1: ShareH1,
  h2: ShareH2,
  h3: ShareH3,
  h4: ShareH4,
  h5: ShareH5,
  h6: ShareH6,
  table: ShareTable,
  img: ({ node: _node, ...props }) => <ShareImage {...props} />,
  li: ShareCommentListItem,
  dd: shareCommentText('dd'),
  div: shareCommentText('div'),
  dt: shareCommentText('dt'),
  figcaption: shareCommentText('figcaption'),
  summary: shareCommentText('summary')
}
