import React, { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { toCodeClipboardText } from '@/lib/clipboard/clipboard-line-endings'

const COPIED_MS = 1500

function textOf(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join('')
  }
  return React.isValidElement<{ children?: React.ReactNode }>(node)
    ? textOf(node.props.children)
    : ''
}

function languageOf(children: React.ReactNode): string | undefined {
  const [code] = React.Children.toArray(children)
  const className = React.isValidElement<{ className?: string }>(code) ? code.props.className : ''
  return /(?:^|\s)language-([^\s]+)/.exec(className ?? '')?.[1]
}

const PATCH_LINES: readonly [start: RegExp, name: string][] = [
  [/^(?:\+{3} |-{3} |diff |index )/, 'is-file'],
  [/^@@ /, 'is-place'],
  [/^\+/, 'is-added'],
  [/^-/, 'is-removed']
]

/** What a patch adds and takes away, told apart by more than the color of the words. */
function PatchLines({ text }: { text: string }): React.JSX.Element {
  return (
    <code>
      {text.split(/(?<=\n)/).map((line, index) => {
        const kind = PATCH_LINES.find(([start]) => start.test(line))?.[1]
        return kind ? (
          <span key={index} className={kind}>
            {line}
          </span>
        ) : (
          line
        )
      })}
    </code>
  )
}

/** Code with its language and a way to copy it: under the pointer, and on a phone in a row of its own. */
export function ReaderCodeBlock({
  children,
  ...props
}: React.ComponentProps<'pre'>): React.JSX.Element {
  const t = useTranslate()
  const [isCopied, setIsCopied] = useState(false)
  const language = languageOf(children)
  // Without the last line break: a terminal would run what is pasted.
  const text = textOf(children).replace(/\r?\n$/, '')
  useEffect(() => {
    if (!isCopied) {
      return
    }
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [isCopied])
  const copy = (): void => {
    window.api.ui.writeClipboardText(toCodeClipboardText(text)).then(
      () => setIsCopied(true),
      () =>
        toast.error(
          t('markdownReader.copyFailed', 'Copying is not allowed here. Select the text instead.')
        )
    )
  }
  const label = t('auto.components.editor.CodeBlockCopyButton.1f9f4def45', 'Copy code')
  return (
    <div className="markdown-reader-code">
      <pre {...props}>
        {language === 'diff' || language === 'patch' ? (
          <PatchLines text={textOf(children)} />
        ) : (
          children
        )}
      </pre>
      <div data-orca-export-hide="true" data-share-comment-chrome="">
        <span>{language}</span>
        <button type="button" aria-label={label} title={label} onClick={copy}>
          {isCopied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </button>
      </div>
    </div>
  )
}
