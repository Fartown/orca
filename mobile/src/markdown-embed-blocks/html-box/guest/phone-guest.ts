import { GUEST_CODE } from './guest-code'
import { GUEST_ELEMENTS } from './guest-elements'
import { GUEST_FILES } from './guest-files'
import { GUEST_FORMS } from './guest-forms'
import { GUEST_LACKS } from './guest-lacks'
import { GUEST_MEDIA } from './guest-media'
import { GUEST_SCHEME } from './guest-scheme'
import { GUEST_SHEETS } from './guest-sheets'

export type PhoneGuestSettings = {
  scheme: 'light' | 'dark'
  words: { film: string; sound: string; frame: string; open: string }
}

/** What the phone adds to the script of a page, for all its frame does without: a network, first of all. */
export function phoneGuestScript(settings: PhoneGuestSettings): string {
  return [
    `{\nconst PHONE = ${JSON.stringify(settings).replaceAll('<', '\\u003c')}`,
    GUEST_FILES,
    GUEST_FORMS,
    GUEST_ELEMENTS,
    GUEST_MEDIA,
    GUEST_SHEETS,
    GUEST_CODE,
    GUEST_SCHEME,
    GUEST_LACKS,
    '}'
  ].join('\n')
}
