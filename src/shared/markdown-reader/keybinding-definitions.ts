import { platformBindings } from '../keybindings/definitions-support'
import type { KeybindingDefinition } from '../keybindings/types'

export const MARKDOWN_READER_KEYBINDINGS: readonly KeybindingDefinition[] = [
  {
    id: 'editor.markdownGoTo',
    title: 'Go to Heading or Document',
    group: 'Editors',
    scope: 'editor',
    searchKeywords: ['shortcut', 'editor', 'markdown', 'heading', 'document', 'jump', 'go to'],
    defaultBindings: platformBindings(['Mod+Shift+K'])
  },
  {
    id: 'editor.markdownSidePanels',
    title: 'Toggle Markdown Side Panels',
    group: 'Editors',
    scope: 'editor',
    searchKeywords: ['shortcut', 'editor', 'markdown', 'contents', 'comments', 'panel', 'focus'],
    defaultBindings: platformBindings(['Mod+Backslash'])
  }
]
