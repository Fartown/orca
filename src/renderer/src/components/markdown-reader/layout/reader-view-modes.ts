import { BookOpen, Pencil } from 'lucide-react'
import { translate } from '@/i18n/i18n'

/** What the views of a Markdown document are called where it can be read, edited, or seen as it is written. */
export const MARKDOWN_VIEW_MODE_METADATA = {
  preview: {
    get label() {
      return translate('markdownReader.view.read', 'Read')
    },
    icon: BookOpen
  },
  rich: {
    get label() {
      return translate('markdownReader.view.edit', 'Edit')
    },
    icon: Pencil
  }
}
