import { LOCAL_COMMAND_FLAGS } from '../arguments/args'
import type { CommandSpec } from '../discovery/command-spec'

const WHOSE_LARK_CLI =
  'Runs lark-cli, Feishu’s own command line, on the computer this command runs on, as the account logged in there. In a terminal of an SSH host, that is the host.'

export const FEISHU_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['feishu', 'pull'],
    summary: 'Save a Feishu document as Markdown, with its whiteboards, web pages and images',
    rootHelp: {
      section: 'Feishu',
      summary: 'Save a Feishu document as Markdown, with all it shows'
    },
    usage: 'orca feishu pull <link> [--out <folder>] [--overwrite] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'link', 'out', 'overwrite'],
    booleanFlags: ['overwrite'],
    positionalArgs: ['link'],
    examples: ['orca feishu pull https://example.feishu.cn/docx/abc --out ./docs'],
    notes: [
      'Writes <title>.md, and what it shows into a folder <title> beside it. The document in Feishu is only read.',
      WHOSE_LARK_CLI
    ]
  },
  {
    path: ['feishu', 'push'],
    summary: 'Make a new Feishu document of a Markdown file, with all it shows',
    rootHelp: { section: 'Feishu', summary: 'Make a new Feishu document of a Markdown file' },
    usage: 'orca feishu push <file> [--title <text>] [--folder <link>] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'file', 'title', 'folder'],
    positionalArgs: ['file'],
    examples: ['orca feishu push ./docs/plan.md', 'orca feishu push ./plan.md --title "Plan"'],
    notes: [
      'Every push makes another document. It never changes one that is already in Feishu.',
      WHOSE_LARK_CLI
    ]
  }
]

export const FEISHU_FLAG_HELP: Record<string, Record<string, string>> = {
  'feishu pull': {
    link: '--link <link>          Link of the document or wiki page; also accepted positionally',
    out: '--out <folder>         Where to save it (default: the current folder)',
    overwrite: '--overwrite            Replace the files an earlier pull of it saved'
  },
  'feishu push': {
    file: '--file <path>          The Markdown file; also accepted positionally',
    title:
      '--title <text>         Title of the document (default: its title: field, the one # heading it starts with, or the file name)',
    folder: '--folder <link>        Link of the Feishu folder or wiki page to put it in'
  }
}
