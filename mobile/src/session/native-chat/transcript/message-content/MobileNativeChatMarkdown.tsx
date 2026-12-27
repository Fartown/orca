import type { ComponentProps } from 'react'
import { quoteClaudeInsights } from '../../../../../../src/shared/markdown/claude-insight-quotes'
import { MobileMarkdown } from '../../../../components/markdown/MobileMarkdown'
import { useMobileNativeChatOpenFile } from '../../links/mobile-native-chat-open-file-context'
import { useSessionLinkAwareOpenFile } from '../../../../session-status-bot-wake/mobile-session-link-open-context'

/** Chat markdown: generic markdown with the chat's file opener, so file paths in any chat text open,
 *  and desktop chat's math delimiters. */
export function MobileNativeChatMarkdown(
  props: Omit<ComponentProps<typeof MobileMarkdown>, 'onOpenFile' | 'chatMath'>
): React.JSX.Element {
  const onOpenFile = useSessionLinkAwareOpenFile(useMobileNativeChatOpenFile())
  return (
    <MobileMarkdown
      {...props}
      content={quoteClaudeInsights(props.content ?? '', props.growing ?? false)}
      chatMath
      onOpenFile={onOpenFile}
    />
  )
}
