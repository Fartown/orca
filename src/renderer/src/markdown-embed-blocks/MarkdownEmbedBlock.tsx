import type React from 'react'
import { useMemo } from 'react'
import { CloudDownload, SquareDashed } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { matchMarkdownEmbedTag } from '../../../shared/markdown-embed-blocks/embed-tag'
import {
  EMBED_IN_FEISHU_LANGUAGE,
  EMPTY_EMBED_LANGUAGE,
  languageOfEmbedFile
} from '../../../shared/markdown-embed-blocks/embed-tag-code'
import type { MarkdownEmbedFence } from './embed-fence'
import { EmbedFileBlock } from './EmbedFileBlock'
import { EmbedNote } from './EmbedNote'
import { EmbedSourceBlock, type EmbedPlace } from './EmbedSourceBlock'

/** A block that is still in Feishu, by what its author called it there. */
function InFeishuNote({ tag }: { tag: string }): React.JSX.Element {
  const t = useTranslate()
  const name = useMemo(() => matchMarkdownEmbedTag(tag, 0)?.attributes.get('alt'), [tag])
  return (
    <EmbedNote icon={<CloudDownload />} detail={name}>
      {t(
        'markdownEmbedBlocks.stillInFeishu',
        'This block is still in Feishu. Import it to see it here.'
      )}
    </EmbedNote>
  )
}

/** A fence or tag shown as what it describes: a page that runs, a drawing, or why there is none. */
export function MarkdownEmbedBlock({
  language,
  source,
  ...place
}: MarkdownEmbedFence & EmbedPlace): React.JSX.Element {
  const t = useTranslate()
  const file = languageOfEmbedFile(language)
  if (file !== null) {
    // The file is whole, however much of the message that names it is still to come.
    return <EmbedFileBlock language={file} path={source} className={place.className} />
  }
  if (language === EMBED_IN_FEISHU_LANGUAGE) {
    return <InFeishuNote tag={source} />
  }
  if (language === EMPTY_EMBED_LANGUAGE) {
    return (
      <EmbedNote icon={<SquareDashed />}>
        {t('markdownEmbedBlocks.nothingInIt', 'This block has nothing in it yet')}
      </EmbedNote>
    )
  }
  return <EmbedSourceBlock language={language} source={source} {...place} />
}
