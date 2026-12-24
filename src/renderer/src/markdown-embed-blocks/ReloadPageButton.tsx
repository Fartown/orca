import type React from 'react'
import { useEffect, useState } from 'react'
import { CircleAlert, RotateCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { EmbedIconButton } from './EmbedBlockToolbar'

const FEEDBACK_MS = 2_500

/** Starts a page over, and says beside the icon when there was nothing new to start from. */
export function ReloadPageButton({
  reload
}: {
  /** False when the file the page is in could not be read; the page is then left as it is. */
  reload: () => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const [status, setStatus] = useState<'idle' | 'reading' | 'failed'>('idle')
  useEffect(() => {
    if (status !== 'failed') {
      return
    }
    const resetting = window.setTimeout(() => setStatus('idle'), FEEDBACK_MS)
    return () => window.clearTimeout(resetting)
  }, [status])
  const onClick = async (): Promise<void> => {
    if (status !== 'reading') {
      setStatus('reading')
      setStatus((await reload()) ? 'idle' : 'failed')
    }
  }
  return (
    <EmbedIconButton
      label={t('markdownEmbedBlocks.reload', 'Reload')}
      size={status === 'failed' ? 'xs' : 'icon-xs'}
      onClick={() => void onClick()}
    >
      {status === 'failed' ? (
        <>
          <CircleAlert className="size-3.5 text-destructive" />
          {t('markdownEmbedBlocks.fileUnreadable', 'This file could not be read')}
        </>
      ) : (
        <RotateCw className={cn('size-3.5', status === 'reading' && 'animate-spin')} />
      )}
    </EmbedIconButton>
  )
}
